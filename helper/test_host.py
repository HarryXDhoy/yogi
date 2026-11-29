"""Portability checks. Run with python -B helper/test_host.py from the project."""
from collections import deque
import json
import os
from pathlib import Path
import queue
import socket
import struct
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from unittest.mock import Mock, patch

import host

PNG_URL = ("data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAA"
           "C0lEQVR42mP8/x8AAwMCAO+tcXsAAAAASUVORK5CYII=")


def frame(value):
    body = json.dumps(value, ensure_ascii=False).encode("utf-8")
    return struct.pack("=I", len(body)) + body


class NativeHostTests(unittest.TestCase):
    def test_binary_frame_and_clean_exit_while_browser_keeps_port_open(self):
        # The first length byte is a Windows text-mode EOF (or a newline).
        for length_byte in (10, 26):
            with self.subTest(length_byte=length_byte):
                request = {"type": "invalid", "label": "호환성\r\n", "padding": ""}
                request["padding"] = "x" * ((length_byte - len(frame(request)) + 4) % 256)
                data = frame(request)
                self.assertEqual(len(data[4:]) % 256, length_byte)
                with subprocess.Popen([sys.executable, "-B", host.__file__, host.EXTENSION],
                                      stdin=subprocess.PIPE, stdout=subprocess.PIPE) as proc:
                    try:
                        # Length and UTF-8 body can arrive in separate pipe writes.
                        proc.stdin.write(data[:2])
                        proc.stdin.flush()
                        proc.stdin.write(data[2:])
                        proc.stdin.flush()
                        self.assertEqual(proc.wait(timeout=5), 0)
                        response = proc.stdout.read()
                    finally:
                        if proc.poll() is None:
                            proc.kill()
                self.assertEqual(struct.unpack("=I", response[:4])[0], len(response[4:]))
                self.assertEqual(json.loads(response[4:])["code"], "invalid")

    def test_port_cancel_disconnect_and_deadline_release_subprocess(self):
        # A synthetic App Server owns a real loopback listener and does not
        # cooperate with shutdown. The host must reclaim the process and port.
        child = """
import json, socket, time
with socket.socket() as listener:
    listener.bind(('127.0.0.1', 0))
    listener.listen(1)
    print(json.dumps({'method':'ready','port':listener.getsockname()[1]}), flush=True)
    time.sleep(30)
"""
        cases = [("login", "cancel", "cancelled"), ("guide", "disconnect", "cancelled"),
                 ("guide", "timeout", "network"), ("login", "timeout", "login")]
        for operation, ending, expected in cases:
            with self.subTest(operation=operation, ending=ending), tempfile.TemporaryDirectory() as tmp:
                read_fd, write_fd = os.pipe()
                with os.fdopen(read_fd, "rb", buffering=0) as native_in, os.fdopen(write_fd, "wb", buffering=0) as browser:
                    events, cancelled = queue.Queue(), threading.Event()
                    reader = threading.Thread(target=host.read_port, args=(native_in, events, cancelled), daemon=True)
                    reader.start()
                    browser.write(frame({"type": operation}))
                    self.assertEqual(events.get(timeout=3), ("chrome", {"type": operation}))
                    request = host.Request(operation, events, cancelled)
                    server = host.Server([sys.executable, "-u", "-c", child], tmp, host.server_environment(), request)
                    try:
                        port = server.receive()["port"]
                        if ending == "cancel":
                            browser.write(frame({"type": "cancel"}))
                        elif ending == "disconnect":
                            browser.close()
                        else:
                            request.deadline = time.monotonic() + .08
                        with self.assertRaises(host.Problem) as error:
                            server.call("stall", {})
                        self.assertEqual(error.exception.code, expected)
                    finally:
                        server.close()
                        browser.close()
                        reader.join(timeout=2)
                    self.assertFalse(reader.is_alive())
                    self.assertIsNotNone(server.proc.poll())
                    with socket.socket() as probe:
                        probe.settimeout(1)
                        self.assertNotEqual(probe.connect_ex(("127.0.0.1", port)), 0)

    def test_npm_platform_packages_and_no_shell_shims(self):
        with tempfile.TemporaryDirectory() as tmp:
            modules = Path(tmp) / "node_modules"
            variant = ("codex-win32-x64", "x86_64-pc-windows-msvc")
            paths = list(host.npm_binaries(modules, "codex.exe", variant))
            tail = Path("vendor/x86_64-pc-windows-msvc/codex/codex.exe")
            self.assertIn(modules / "@openai/codex-win32-x64" / tail, paths)
            self.assertIn(modules / "@openai/codex/node_modules/@openai/codex-win32-x64" / tail, paths)
            shim = Path(tmp) / "codex.cmd"
            shim.write_text("@echo off", encoding="utf-8")
            shim.chmod(0o700)
            self.assertFalse(host.native_executable(shim))

    def test_old_record_falls_back_to_matching_private_binary(self):
        with tempfile.TemporaryDirectory() as tmp:
            app = Path(tmp)
            wrong = app / "old-cli"
            right = app / "runtime/node_modules/@openai/codex-linux-x64/vendor/x86_64-unknown-linux-musl/codex"
            right /= "codex.exe" if os.name == "nt" else "codex"
            right.parent.mkdir(parents=True)
            right.touch()
            wrong.touch()
            record = app / "codex-path.txt"
            record.write_text(str(wrong.resolve()), encoding="utf-8")
            def version(args, *unused, **options):
                return (host.VERIFIED_CLI if Path(args[0]) == right.resolve() else "other").encode()
            with patch.object(host, "platform_package", return_value=("codex-linux-x64", "x86_64-unknown-linux-musl")), \
                 patch.object(host, "native_executable", side_effect=lambda p: p.is_file()), \
                 patch.object(host, "command_output", side_effect=version):
                self.assertEqual(host.find_binary(app, env={}), str(right.resolve()))
            self.assertEqual(record.read_text(encoding="utf-8"), str(wrong.resolve()))



class ReplySchemaTests(unittest.TestCase):
    @staticmethod
    def dialogue(candidates, answer, draft, page=None, image=None):
        server = Mock()
        server.call.side_effect = [
            {"account": {"type": "chatgpt", "planType": "plus"}},
            {"model": "selected", "modelProvider": "openai", "thread": {"id": "thread"}},
            {"data": []},
            {"turn": {"id": "turn"}},
        ]
        server.events = deque([
            {"method": "item/completed", "params": {"threadId": "thread", "turnId": "turn", "item": {
                "type": "agentMessage", "text": json.dumps(answer, ensure_ascii=False)}}},
            {"method": "turn/completed", "params": {"threadId": "thread", "turn": {"id": "turn", "status": "completed"}}},
        ])
        result = host.dialogue(server, Path("."), "질문", candidates, {"id": "selected", "effort": "low"}, draft, page=page, image=image)
        assert result["effort"] == "low" and server.call.call_args.args[1]["effort"] == "low"
        parts = server.call.call_args.args[1]["input"]
        if image:
            assert parts == [{"type":"text","text":json.dumps(page,ensure_ascii=False)}, {"type":"image","url":image}]
        else:
            assert len(parts) == 1 and parts[0]["type"] == "text"
        return json.loads(result["text"]), server.call.call_args.args[1]["outputSchema"]

    def test_turn_schemas_bind_only_current_ids_and_allow_abstention(self):
        reply = {"targetId": "guide-b", "guide": "검색칸을 선택해요.", "reason": "검색어를 적을 수 있어요.", "action": "focus"}
        candidates = [{"id": item, "role": "textbox", "name": "검색"} for item in ("guide-a", "guide-b")]
        result, guide = self.dialogue(candidates, reply, draft=False)
        self.assertEqual(result, reply)
        draft_reply = {**reply, "targetId": "", "action": "input", "text": ""}
        result, draft = self.dialogue([{"id": "draft-c", "role": "textbox", "name": "메모"}], draft_reply, draft=True)
        self.assertEqual(result, draft_reply)
        self.assertEqual(guide["properties"]["targetId"]["enum"], ["guide-a", "guide-b", ""])
        self.assertEqual(draft["properties"]["targetId"]["enum"], ["draft-c", ""])
        self.assertEqual(guide["properties"]["action"]["enum"], list(host.ACTIONS))
        self.assertEqual(draft["properties"]["action"]["enum"], ["input"])
        self.assertNotIn("text", guide["required"])
        self.assertIn("text", draft["required"])

    def test_postvalidation_rejects_foreign_missing_and_nonstring_ids_for_both_modes(self):
        candidates = [{"id": "current", "role": "textbox", "name": "검색"}]
        for draft in (True, False):
            base = {"guide": "입력해요.", "reason": "검색해요.", "action": "input"}
            if draft:
                base["text"] = "연필"
            for addition in ({"targetId": "prior-request"}, {"targetId": "current "}, {"targetId": 1}, {}):
                with self.subTest(draft=draft, addition=addition), self.assertRaises(host.Problem) as error:
                    self.dialogue(candidates, {**base, **addition}, draft)
                self.assertEqual(error.exception.code, "target_mismatch")

    def test_other_schema_errors_preserve_invalid_code(self):
        schema = host.reply_schema([{"id": "current"}], draft=True)
        reply = {"targetId": "current", "guide": "입력해요.", "reason": "검색해요.", "action": "input", "text": "연필"}
        for answer in ("[]", "malformed", json.dumps({**reply, "extra": "code"}),
                       json.dumps({**reply, "action": "click"}), json.dumps({**reply, "reason": 4}),
                       json.dumps({k: v for k, v in reply.items() if k != "text"})):
            with self.subTest(answer=answer), self.assertRaises(host.Problem) as error:
                host.validate_reply(answer, schema)
            self.assertEqual(error.exception.code, "invalid")

    def test_page_step_validates_observed_ids_range_and_verbatim_completion(self):
        observation_id = "8773d415-8305-44bc-b60d-2065063b03fd"
        bounds = {"min": "-1", "max": 1, "step": 0.25}
        candidate = {"id": "s", "name": "값", "role": "slider", "actions": ["select"], "range": bounds, "raw": "private"}
        page = host.page_input({"goal": "결과 확인", "observationId": observation_id, "observation": ["현재 표시된 결과"],
                                "history": [], "candidates": [candidate], "raw": "private"})
        self.assertNotIn("private", repr(page))
        value = {"observationId": observation_id, "targetId": "s", "guide": "값을 골라요.",
                 "reason": "선택한 값이 표시됩니다.", "action": "select", "value": "-0.75"}
        answer, schema = self.dialogue(page["candidates"], value, False, page)
        self.assertEqual(answer, value)
        self.assertEqual(schema["properties"]["observationId"]["enum"], [observation_id])
        self.assertEqual(schema["properties"]["action"]["enum"], ["select", "done", "blocked"])
        for change, code in (({"observationId": "stale"}, "target_mismatch"), ({"targetId": "stale"}, "target_mismatch"),
                             ({"action": "focus", "value": ""}, "invalid"), ({"action": "click"}, "invalid"),
                             ({"value": "0.1"}, "invalid"), ({"value": "NaN"}, "invalid"),
                             ({"targetId": "", "action": "done", "value": "다른 화면"}, "unverified")):
            with self.subTest(change=change), self.assertRaises(host.Problem) as error:
                host.validate_reply(json.dumps({**value, **change}), schema, page)
            self.assertEqual(error.exception.code, code)
        empty = host.page_input({**page, "candidates": []})
        outcome = {**value, "targetId": "", "action": "done", "value": "표시된 결과"}
        result, schema = self.dialogue([], outcome, False, empty)
        self.assertEqual(result, outcome)
        self.assertEqual(schema["properties"]["targetId"]["enum"], [""])
        self.assertEqual(schema["properties"]["action"]["enum"], ["done", "blocked"])
        schema = host.reply_schema([{**candidate, "actions": []}], False, observation_id)
        self.assertEqual(schema["properties"]["action"]["enum"], ["done", "blocked"])

    def test_observation_attaches_inline_png_only_and_keys_remain_candidate_scoped(self):
        uid = "8773d415-8305-44bc-b60d-2065063b03fd"
        c = {"id":"e","name":"입력","role":"textbox","actions":["press","replace"],"keys":["Enter"]}
        page = host.page_input({"goal":"화면 확인","observationId":uid,"observation":[],"history":[],"candidates":[c]})
        answer = {"observationId":uid,"targetId":"e","action":"press","value":"Enter","guide":"검색해요.","reason":"결과가 보여요."}
        result, schema = self.dialogue([c],answer,False,page,host.checked_png(PNG_URL))
        self.assertEqual(result,answer)
        for action, value in (("press","Home"),("press","Ctrl+Enter"),("type","new"),("replace","")):
            with self.assertRaises(host.Problem):
                host.validate_reply(json.dumps({**answer,"action":action,"value":value}),schema,page)
        host.validate_reply(json.dumps({**answer,"action":"replace","value":"new"}),schema,page)
        for image in ("file:///local", "https://example.invalid/image", "data:image/jpeg;base64,AAA=", PNG_URL+"%"):
            with self.assertRaises(host.Problem):
                host.checked_png(image)


class AccountModelTests(unittest.TestCase):
    def setUp(self):
        self.account = {"type": "chatgpt", "planType": "plus", "email": "private@example.invalid"}
        self.quota = {"ordinaryUsageAllowed": True, "accountId": "private-account-id"}
        self.has_default = True
        self.list_pages = []
        self.extra_models = []
        self.server = Mock()
        self.server.call.side_effect = self.rpc

    @staticmethod
    def model(slug, **flags):
        return {"model": slug, "displayName": slug.upper(), "inputModalities": ["text"],
                "supportedReasoningEfforts": [{"reasoningEffort": "low"}], **flags}

    def rpc(self, method, params):
        if method == "initialize":
            return {}
        if method == "account/read":
            return {"account": self.account}
        if method == "account/rateLimits/read":
            self.assertFalse(params["supportsLunaReserve"])
            return self.quota
        if method == "model/list":
            self.assertIs(params["includeHidden"], False)
            self.list_pages.append(params.get("cursor"))
            if params.get("cursor") == "next":
                return {"data": [self.model("new-text", isDefault=self.has_default), *self.extra_models], "nextCursor": None}
            return {"data": [self.model(host.TEMPLATE_MODEL), self.model("internal", hidden=True),
                             self.model("voice", inputModalities=["audio"])], "nextCursor": "next"}
        self.fail(f"Unexpected inference or metadata RPC: {method}")

    def run_op(self, req):
        with patch.object(host, "find_binary", return_value="codex"), patch.object(host, "server_args", return_value=[]), \
             patch.object(host, "Server", return_value=self.server), patch.object(host, "restricted_catalog") as catalog, \
             patch.object(host, "dialogue", side_effect=lambda _s, _f, _q, _c, m, **kwargs: m["id"]):
            result = host.handle(req)
            if req["type"] in ("status", "login"):
                catalog.assert_not_called()
            return result

    def test_status_and_signed_in_login_list_public_models_without_a_turn(self):
        for op in ("status", "login"):
            with self.subTest(op=op):
                self.list_pages.clear()
                result = self.run_op({"type": op})
                self.assertEqual(self.list_pages, [None, "next"])
                levels = {"defaultEffort": "low", "efforts": ["low"]}
                self.assertEqual(result, {"models": [{"id": host.TEMPLATE_MODEL, "name": host.TEMPLATE_MODEL.upper(), **levels},
                                                      {"id": "new-text", "name": "NEW-TEXT", **levels}], "defaultModel": "new-text"})

    def test_reasoning_levels_list_shallow_first_and_only_reported_levels_apply(self):
        reported = [{"reasoningEffort": level} for level in ("xhigh", "bogus", "high", "medium", "low")]
        self.extra_models = [self.model("deep", supportedReasoningEfforts=reported)]
        row = next(m for m in self.run_op({"type": "status"})["models"] if m["id"] == "deep")
        self.assertEqual(row, {"id": "deep", "name": "DEEP", "defaultEffort": "low", "efforts": ["low", "medium", "high", "xhigh"]})
        payload = {"question": "확대", "candidates": [{"id": "one", "role": "button", "name": "확대"}]}

        def turn(req):
            with patch.object(host, "find_binary", return_value="codex"), patch.object(host, "server_args", return_value=[]), \
                 patch.object(host, "Server", return_value=self.server) as server, patch.object(host, "restricted_catalog") as catalog, \
                 patch.object(host, "dialogue", side_effect=lambda _s, _f, _q, _c, m, **kwargs: m):
                selected = host.handle({**payload, "type": "guideWithModel", **req})
                self.assertEqual(catalog.call_args.args[4]["effort"], selected["effort"])
                self.assertIn("model_reasoning_effort=" + json.dumps(selected["effort"]), server.call_args.args[0])
                return selected["effort"]

        self.assertEqual(turn({"model": "deep", "effort": "high"}), "high")
        self.assertEqual(turn({"model": "deep", "effort": "xhigh"}), "xhigh")
        self.assertEqual(turn({"model": "deep", "effort": ""}), "low")
        self.assertEqual(turn({"model": "deep"}), "low")
        self.assertEqual(turn({"model": "", "effort": "low"}), "low")
        for req in ({"model": "deep", "effort": "bogus"}, {"model": "new-text", "effort": "high"},
                    {"model": "", "effort": "medium"}, {"model": "deep", "effort": ["high"]}, {"model": "deep", "effort": 3}):
            with self.subTest(req=req), self.assertRaises(host.Problem) as error:
                turn(req)
            self.assertEqual(error.exception.code, "setup")

    def test_deeper_levels_extend_only_their_own_budget(self):
        for effort, seconds in (("", 75), ("none", 75), ("low", 75), ("medium", 120), ("high", 180), ("xhigh", 300),
                                ("bogus", 75), (["high"], 75), (None, 75)):
            with self.subTest(effort=effort):
                budget = host.Request("guideWithModel", effort=effort).deadline - time.monotonic()
                self.assertAlmostEqual(budget, seconds, delta=1)
        self.assertAlmostEqual(host.Request("login", effort="high").deadline - time.monotonic(), 300, delta=1)
        for effort, hint in (("high", True), ("low", False)):
            late = host.Request("guideWithModel", effort=effort)
            late.deadline = time.monotonic() - 1
            with self.assertRaises(host.Problem) as error:
                late.remaining()
            self.assertEqual(error.exception.code, "network")
            self.assertEqual("생각 깊이" in str(error.exception), hint)

    def test_status_distinguishes_login_and_ordinary_quota(self):
        self.account = {"type": "apiKey"}
        with self.assertRaises(host.Problem) as error:
            self.run_op({"type": "status"})
        self.assertEqual(error.exception.code, "login")
        self.account = {"type": "chatgpt", "planType": "plus"}
        for report in ({"ordinaryUsageAllowed": False}, {"ordinaryUsageAllowed": None, "rateLimitsByLimitId": {
                        "codex": {"limitId": "codex", "rateLimitReachedType": "rate_limit_reached"}}}):
            self.quota = report
            with self.assertRaises(host.Problem) as error:
                self.run_op({"type": "status"})
            self.assertEqual(error.exception.code, "limit")
        self.quota = {"ordinaryUsageAllowed": None, "rateLimits": {"limitId": "unrelated",
                      "primary": {"usedPercent": 100}, "rateLimitReachedType": "rate_limit_reached"}}
        self.assertEqual(self.run_op({"type": "status"})["defaultModel"], "new-text")

    def test_guide_rejects_an_unavailable_selection_and_preserves_visible_ids(self):
        payload = {"question": "확대", "candidates": [{"id": "one", "role": "button", "name": "확대"}]}
        for unsupported in ("internal", "invented-model", None):
            with self.assertRaises(host.Problem) as error:
                self.run_op({**payload, "type": "guideWithModel", "model": unsupported})
            self.assertEqual(error.exception.code, "setup")
        self.assertEqual(self.run_op({**payload, "type": "guideWithModel", "model": ""}), "new-text")
        self.assertEqual(self.run_op({**payload, "type": "guideWithModel", "model": host.TEMPLATE_MODEL}), host.TEMPLATE_MODEL)
        self.assertEqual(self.run_op({**payload, "type": "guide"}), host.TEMPLATE_MODEL)
        self.has_default = False
        self.assertEqual(self.run_op({"type": "status"})["defaultModel"], "")
        with self.assertRaises(host.Problem) as error:
            self.run_op({**payload, "type": "guideWithModel"})
        self.assertEqual(error.exception.code, "setup")
        self.assertEqual(self.run_op({**payload, "type": "guideWithModel", "model": "new-text"}), "new-text")

    def test_retargeting_keeps_tool_registry_closed(self):
        stock = {"models": [{"slug": host.TEMPLATE_MODEL, "shell_type": "unified_exec", "apply_patch_tool_type": "freeform",
                             "experimental_supported_tools": ["exec"], "model_messages": {"persistent_instructions": "private"}}]}
        selected = {"id": "new-text", "name": "New Text", "effort": "medium"}
        for visual in (False, True):
            with tempfile.TemporaryDirectory() as tmp, patch.object(host, "command_output", return_value=json.dumps(stock)):
                path = host.restricted_catalog("codex", Path(tmp), {}, host.Request("agentObserveWithModel"), selected, use_image=visual)
                entry, = json.loads(path.read_text(encoding="utf-8"))["models"]
            self.assertEqual(entry["input_modalities"], ["text","image"] if visual else ["text"])
            self.assertEqual(entry["slug"], "new-text")
            self.assertEqual(entry["shell_type"], "disabled")
            self.assertEqual(entry["experimental_supported_tools"], [])
            self.assertIsNone(entry["apply_patch_tool_type"])
            self.assertIsNone(entry["model_messages"])
            self.assertEqual(entry["multi_agent_version"], "disabled")
            self.assertTrue(entry["node_repl_disabled"])

    def test_native_vision_uses_current_model_modality_and_only_retries_explicit_unsupported(self):
        uid = "8773d415-8305-44bc-b60d-2065063b03fd"
        page = {"goal":"확인","observationId":uid,"observation":[],"history":[],"candidates":[]}
        request = {"type":"agentObserveWithModel","model":"chosen","payload":page,"image":PNG_URL}
        for support, failure, sent in ((False,None,[False]), (True,None,[True]),
                                       (True,"image_unsupported",[True,False]), (True,"limit",[True])):
            calls = []
            choice = {"id":"chosen","name":"Chosen","effort":"low","image":support}
            def dialogue(_server,_dir,_q,_c,selected,**kwargs):
                self.assertEqual(selected["id"],"chosen")
                use = bool(kwargs.get("image"))
                calls.append(use)
                if use and failure:
                    raise host.Problem(failure,"실패")
                return {"text":"ok","model":"chosen"}
            with self.subTest(support=support,failure=failure), patch.object(host,"find_binary",return_value="codex"), \
                 patch.object(host,"server_args",return_value=[]), patch.object(host,"Server"), patch.object(host,"initialize"), \
                 patch.object(host,"account_models",return_value=({"chosen":choice},"chosen")), \
                 patch.object(host,"restricted_catalog") as catalog, patch.object(host,"dialogue",side_effect=dialogue):
                if failure == "limit":
                    with self.assertRaises(host.Problem) as err:
                        host.handle(request)
                    self.assertEqual(err.exception.code,"limit")
                else:
                    status=host.handle(request)["imageStatus"]
                    self.assertEqual(status, "used" if support and not failure else "unsupported")
                self.assertIs(catalog.call_args.kwargs["use_image"],support)
                self.assertEqual(calls,sent)


if __name__ == "__main__":
    unittest.main()
