// Safe, small authoring syntax. Unrecognized syntax remains plain text.
export const shortDashes=value=>typeof value==='string'?value.replaceAll('—','-'):value;
export function parseSlideLine(line){
 let text=shortDashes(String(line||'')),kind='bullet';
 if(text.startsWith('!red ')){kind='negative';text=text.slice(5);}
 else if(text.startsWith('!green ')){kind='positive';text=text.slice(7);}
 else if(text.startsWith('! ')){kind='section';text=text.slice(2);}
 else if(text.startsWith('? ')){kind='discussion';text=text.slice(2);}
 else if(text.startsWith('@ ')){kind='sample';text=text.slice(2);}
 else if(text.startsWith('~ ')){kind='muted';text=text.slice(2);}
 else if(text.startsWith('> ')){kind='indent';text=text.slice(2);}
 else if(text.endsWith(':')&&text.length<85)kind='heading';
 const tokens=[];const re=/\[([^\]\n]+)\]\((https:\/\/[^\s()]+)\)|\*\*([^*\n]+)\*\*|\*([^*\n]+)\*/g;let cursor=0;
 for(const m of text.matchAll(re)){if(m.index>cursor)tokens.push({kind:'plain',text:text.slice(cursor,m.index)});tokens.push(m[1]?{kind:'link',text:m[1],href:m[2]}:{kind:m[3]?'bold':'italic',text:m[3]||m[4]});cursor=m.index+m[0].length;}
 if(cursor<text.length)tokens.push({kind:'plain',text:text.slice(cursor)});
 return {kind,tokens};
}
