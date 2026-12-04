// Deterministic pronunciation hints, not an LLM rewrite. Leave ambiguous
// decimals, IDs, negative amounts, invalid clocks, URLs and code untouched.
const digits=['','일','이','삼','사','오','육','칠','팔','구'];
const hours=['','한','두','세','네','다섯','여섯','일곱','여덟','아홉','열','열한','열두'];
function small(n) {
  let text='';
  for(const [value,unit] of [[1000,'천'],[100,'백'],[10,'십'],[1,'']]) {
    const digit=Math.floor(n/value);n%=value;
    if(digit) text+=(digit===1 && unit ? '' : digits[digit])+unit;
  }
  return text;
}
function korean(n) {
  if(n===0) return '영';
  let result='';
  for(const [value,unit] of [[100000000,'억'],[10000,'만'],[1,'']]) {
    const group=Math.floor(n/value);n%=value;
    if(group) result+=(group===1 && unit==='만' ? '' : small(group))+unit;
  }
  return result;
}
// Only normal unit boundaries or complete known particles/endings. In particular
// "4900원리" and "5시스템" must not become prices/times.
const end=String.raw`(?=$|[^\p{L}\p{N}_]|(?:으로|부터|까지|입니다|이에요|예요|짜리|만|씩|을|를|은|는|이|가|에|도|과|와|의)(?=$|[^\p{L}\p{N}_]))`;
const start=String.raw`(?<![\p{L}\p{N}_.,:/+\-])`;
const money=new RegExp(start+String.raw`(0|[1-9]\d{0,11}|[1-9]\d{0,2}(?:,\d{3}){1,3})[ \t]*원`+end,'gu');
const clock=new RegExp(start+String.raw`(?:(오전|오후)[ \t]*)?(\d{1,2})(?:[ \t]*시(?:[ \t]*(\d{1,2})[ \t]*분)?|:([0-9]{2}))`+end,'gu');
const protectedSpan=/(```[\s\S]*?(?:```|$)|`[^`\n]*(?:`|$)|(?:https?|ftp):\/\/[^\s<>]+|www\.[^\s<>]+|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/g;

export function normalizeKoreanSpeech(text) {
  return text.split(protectedSpan).map((part,index)=>{
    if(index%2) return part;
    return part.replace(money,(match,amount)=>{
      const value=Number(amount.replaceAll(',',''));
      return Number.isSafeInteger(value) && value<=999999999999 ? korean(value)+' 원' : match;
    }).replace(clock,(match,period,hour,minute,colonMinute)=>{
      const h=Number(hour), minutes=minute ?? colonMinute;
      // Bare 5:30 may be a score, ratio or version; only an explicit 오전/오후
      // prefix makes colon notation a supported clock. Use native Korean hours.
      if(h<1 || h>12 || (colonMinute!==undefined && !period) ||
          (minutes!==undefined && Number(minutes)>59)) return match;
      return (period ? period+' ' : '')+hours[h]+' 시'+(minutes===undefined ? '' : ' '+korean(Number(minutes))+' 분');
    });
  }).join('');
}
