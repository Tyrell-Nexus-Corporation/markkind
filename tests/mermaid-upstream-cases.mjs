// Attributed exact-tag/issue fixtures; fence-only adaptations never replace the archived originals.
import original from './fixtures/upstream/mermaid-13.0.0-alpha.3/regressions.json' with {type:'json'};
import {safeSyntax} from './mermaid-qualification-cases.mjs';
const expectations={
  'dom-free-unicode':{family:'flowchart',expected:'fallback',diagnostic:'configuration directives and front matter are disabled',keyword:'description',disposition:'safely rejected by configuration policy'},
  'flow-xss6':{family:'flowchart',expected:'rendered',labels:['xssAttack'],nodeShapes:{'<img/src/onerror=xssAttack`1`>':'rounded'},disposition:'hostile markup remains inert SVG text'},
  'flow-7032-no-space':{family:'flowchart',expected:'rendered',keyword:'flowchart',labels:['bla','B'],relations:[['bla','B']],disposition:'required safe edge-ID syntax; an upstream parser rejection is a compatibility failure'},
  'sequence-wrap':{family:'sequence',expected:'rendered',labels:['A','B','x'],messages:[['A','B','x','->>']],wrapping:{x:true},absent:['wrap:'],disposition:'fixed in pinned parser and drawing path'},
  'sequence-ghsa-7rqq':{family:'sequence',expected:'fallback',keyword:'sequenceDiagram',disposition:'advisory version range is inapplicable; negative control safely rejected'},
  'class-generic-namespace':{family:'class',expected:'rendered',labels:['GenericClass<T>','+addItem(item: T)','+getItem() : T'],classes:[{id:'GenericClass',generic:'T',members:['+addItem(item: T)','+getItem() : T']}],disposition:'fixed in pinned parser and drawing path'},
  'state-7418-multicolon':{family:'state',expected:'rendered',labels:['A','B','info: key: value'],relations:[['A','B']],transitionLabels:{'A -> B':'info: key: value'},disposition:'fixed in pinned parser and drawing path'},
  'er-7472-numeric-rhs':{family:'er',expected:'rendered',labels:['a','1','label'],relationships:[['a','1','zeroOrMore','onlyOne','identifying','label']],disposition:'fixed in pinned parser and drawing path'},
  'pie-negative-recovery':{family:'pie',expected:'fallback',keyword:'pie',disposition:'negative slices rejected rather than partially misrendered'},
  'gantt-6270-excludes':{family:'gantt',expected:'rendered',labels:[],dateFormat:'DD-MM-YYYY',excludes:['weekends','10-02-2025','11-02-2025','12-02-2025','01-05-2025'],tasks:[],disposition:'original empty model retains all five exclusions; scheduled variant checks visible effects'},
  'gantt-layout-work-100y':{family:'gantt',expected:'fallback',keyword:'gantt',disposition:'within work budget but safely rejected for GANTT_EXCLUDES_NOT_DRAWN warning'},
  'dompurify-5904-control':{family:'flowchart',expected:'rendered',labels:['A','B','C','D'],relations:[['A','B'],['A','C'],['B','D'],['C','D']],direction:'TB',disposition:'historical DOM/foreignObject path inapplicable; label control passes'}
};
export const upstreamCases=original.fixtures.map(c=>({...c,...expectations[c.id],originalSource:c.source,source:c.source.replaceAll('\r\n','\n').trimEnd(),adaptation:'Normalize CRLF and remove terminal newline only for fence embedding. Exact original is tested separately.'}));
const unicode=upstreamCases.find(c=>c.id==='dom-free-unicode');
export const upstreamVariants=[
  {id:'sequence-contrast-box-title',family:'sequence',expected:'rendered',
    source:'sequenceDiagram\ntitle: Harbor title\nbox Aqua West\nparticipant A as Ada\nparticipant B as Bex\nend\nA->>B: Hello there',
    labels:['Harbor title','West','Ada','Bex','Hello there'],sequenceTitle:'Harbor title',
    participants:[['A','Ada','participant'],['B','Bex','participant']],messages:[['Ada','Bex','Hello there','->>']],
    boxes:[{label:'West',color:'Aqua',participants:['Ada','Bex']}],
    adaptation:'Synthetic independent-review counterexample. The diagram title must remain above the authored colored box, not silently rely on its contrast correction.'},
  {id:'sequence-contrast-crossing-lifeline',family:'sequence',expected:'rendered',
    source:'sequenceDiagram\nparticipant A\nparticipant B\nparticipant C\nrect rgb(200, 200, 200)\nA->>C: crossing message over B\nend',
    labels:['A','B','C','crossing message over B'],ocr:'crossing message over B',
    participants:[['A','A','participant'],['B','B','participant'],['C','C','participant']],
    messages:[['A','C','crossing message over B','->>']],rectangles:[{color:'rgb(200, 200, 200)',messages:['crossing message over B']}],
    adaptation:'Synthetic independent-review counterexample. The middle lifeline must not impersonate a hidden label or prevent readable message ink.'},
  {id:'sequence-contrast-crossing-activation',family:'sequence',expected:'rendered',
    source:'sequenceDiagram\nparticipant A\nparticipant B\nparticipant C\nrect rgb(200, 200, 200)\nA->>+B: start\nA->>C: crossing message over B\nB-->>-A: done\nend',
    labels:['A','B','C','start','crossing message over B','done'],ocr:'crossing message over B',
    messages:[['A','B','start','->>'],['A','C','crossing message over B','->>'],['B','A','done','-->>']],
    activations:[{participant:'B',start:'start',end:'done'}],rectangles:[{color:'rgb(200, 200, 200)',messages:['start','crossing message over B','done']}],
    adaptation:'Synthetic paint-order regression. A message between nonadjacent lanes crosses an already-active participant; decoration must not split the activation.'},
  {id:'sequence-contrast-cross-head',family:'sequence',expected:'rendered',
    source:'sequenceDiagram\nrect rgb(200, 200, 200)\nA-xB: Cross message\nend',
    labels:['A','B','Cross message'],messages:[['A','B','Cross message','-x']],rectangles:[{color:'rgb(200, 200, 200)',messages:['Cross message']}],
    adaptation:'Synthetic paint-order regression. All halos must precede all three crossing message strokes.'},
  ...safeSyntax.filter(c=>['sequence-base-arrows','sequence-message-modifiers-activation','sequence-notes-autonumber','sequence-fragments','sequence-participant-kinds'].includes(c.id)).map(c=>{
    const lines=c.source.split('\n'),body=lines.findIndex((s,i)=>i>0&&!/^(?:participant|actor)\b/.test(s));
    const participants=(c.participants??[...new Set(c.messages.flatMap(([from,to])=>[from,to]))].map(name=>[name,name,'participant'])).map(([,name])=>name);
    return {...c,id:c.id.replace('sequence-','sequence-contrast-'),expected:'rendered',
      source:[lines[0],'box rgb(128, 128, 128) Contrast group',...lines.slice(1,body),'end',...lines.slice(body)].join('\n'),
      labels:[...c.labels,'Contrast group'],boxes:[{label:'Contrast group',color:'rgb(128, 128, 128)',participants}],
      adaptation:'Synthetic contrast regression. Keep the existing source and independent semantic contract; enclose its declarations in an authored mid-gray box.'};
  }),
  {id:'sequence-contrast-nested-backgrounds',family:'sequence',expected:'rendered',
    source:'sequenceDiagram\nbox rgb(0, 0, 0) Dark group\nactor A as Ada\nend\nbox rgb(255, 255, 255) Light group\nparticipant B as Bex\nend\nA-->>B: Across shades\nrect rgb(128, 128, 128)\nA->>B: Mid gray message\nrect rgba(0, 0, 0, 0.5)\nB-->>A: Nested translucent\nend\nA->>B: After nested\nend',
    labels:['Ada','Bex','Dark group','Light group','Across shades','Mid gray message','Nested translucent','After nested'],ocr:'Nested translucent',
    participants:[['A','Ada','actor'],['B','Bex','participant']],
    messages:[['Ada','Bex','Across shades','-->>'],['Ada','Bex','Mid gray message','->>'],['Bex','Ada','Nested translucent','-->>'],['Ada','Bex','After nested','->>']],
    boxes:[{label:'Dark group',color:'rgb(0, 0, 0)',participants:['Ada']},{label:'Light group',color:'rgb(255, 255, 255)',participants:['Bex']}],
    rectangles:[{color:'rgb(128, 128, 128)',messages:['Mid gray message','Nested translucent','After nested']},{color:'rgba(0, 0, 0, 0.5)',messages:['Nested translucent']}],
    adaptation:'Synthetic contrast counterexample with adjacent opposite colors, nested translucent highlights, an exposed actor label and boundary-crossing solid/dashed connectors.'},
  ...[
    ['railroad-abnf-rewritten-range','2;3*4'],
    ['railroad-abnf-rewritten-open-count','1*;2']
  ].map(([id,count])=>({id,family:'railroad',expected:'fallback',keyword:'railroad-abnf-beta',source:'railroad-abnf-beta\nr = "style:#fff" '+count+'"x"\n;',adaptation:'Synthetic local review regression. The pinned lexer removes a semicolon inside the count token; original token validation must retain source instead of publishing a false or missing count key.'})),
  {id:'railroad-abnf-intact-count-comment',family:'railroad',expected:'rendered',source:'railroad-abnf-beta\nrepeat = 2; legitimate comment\n"Token"\n;',labels:['repeat','Token'],ocr:'Token',railroadRules:[{name:'repeat',tree:['repeat',2,2,['terminal','Token']],repetitions:[{text:'2; legitimate comment\n"Token"',min:2,max:2}]}],repetitionRows:[{rule:'repeat',expression:'2; legitimate comment\n"Token"',min:'2',max:'2'}],adaptation:'Synthetic positive control. An intact count token followed by a real ABNF comment keeps its exact bound and original expression text.'},
  ...[
    ['treemap-zero-conversion-underscore','0_5'],
    ['treemap-zero-conversion-dot','0.0.5'],
    ['treemap-overflow-no-warning','9'.repeat(400)],
    ['treemap-underflow-no-warning','0.'+'0'.repeat(400)+'1']
  ].map(([id,value])=>({id,family:'treemap',expected:'fallback',keyword:'treemap',source:'treemap\n"Root"\n  "Lost": '+value+'\n  "Valid": 2',adaptation:'Synthetic local review regression. Invalid numeric conversion must retain source instead of dropping a leaf.'})),
  {id:'treemap-sum-overflow',family:'treemap',expected:'fallback',keyword:'treemap',source:'treemap\n"Root"\n  "First": '+'9'.repeat(308)+'\n  "Second": '+'9'.repeat(308),adaptation:'Each value is finite, but their total is not. Source stays available rather than presenting zero-area data.'},
  {id:'treemap-legacy-number-control',family:'treemap',expected:'rendered',source:'treemap\n"Root"\n  "Legacy": 1_000\n  "Valid": 2',labels:['Root','Legacy','Valid'],leaves:[['Legacy',1],['Valid',2]],noticeContains:['legacy conversion','1_000 becomes 1'],adaptation:'Positive control for the documented finite legacy conversion, with independently specified leaf values and proportions.'},
  ...[' ','\t','\u00a0','\u2028','\ufeff'].map((space,i)=>({id:'front-matter-trailing-space-'+i,family:'flowchart',expected:'fallback',source:'---'+space+'\nconfig:\n  theme: forest\n  layout: elk.stress\n---\nflowchart LR\nA[Alpha]-->B[Beta]',diagnostic:'configuration directives and front matter are disabled',keyword:'config',adaptation:'Synthetic regression for documented front-matter whitespace. No document-selected theme or layout is allowed.'})),
  {...unicode,id:'dom-free-unicode-without-metadata',expected:'rendered',source:unicode.source.replace(/^---\n[\s\S]*?\n---\n/,''),labels:['Ångström café naïve','مرحبا بالعالم','שלום','Emoji 🚀 ✅','"quoted" and ♥'],relations:[['Ångström café naïve','مرحبا بالعالم'],['مرحبا بالعالم','שלום'],['שלום','Emoji 🚀 ✅'],['Emoji 🚀 ✅','"quoted" and ♥']],direction:'LR',adaptation:'Remove forbidden front matter; otherwise unchanged Unicode fixture.'},
  {id:'gantt-6270-visible-schedule',family:'gantt',expected:'rendered',source:upstreamCases.find(c=>c.id==='gantt-6270-excludes').source+'\ntitle Excluded days\ntodayMarker off\nsection Work\nBuild :b, 07-02-2025, 2d\nShip :s, after b, 1d',labels:['Excluded days','Work','Build','Ship'],ganttTitle:'Excluded days',ganttSections:[['Work',['b','s']]],dateFormat:'DD-MM-YYYY',todayMarker:null,ganttAutoTickHours:24,excludes:['weekends','10-02-2025','11-02-2025','12-02-2025','01-05-2025'],excludedDates:['2025-02-08','2025-02-09','2025-02-10','2025-02-11','2025-02-12','2025-02-15','2025-02-16'],tasks:[{name:'Build',id:'b',start:'07-02-2025',duration:{value:2,unit:'d'},exclusiveEnd:'2025-02-14'},{name:'Ship',id:'s',after:['b'],duration:{value:1,unit:'d'},exclusiveEnd:'2025-02-17',paintEnd:'2025-02-15'}],adaptation:'Add original synthetic tasks and disable the moving today marker; original five-exclusion fixture remains unchanged.'},
  {id:'gantt-layout-work-front-matter',family:'gantt',expected:'fallback',source:'---\nconfig:\n  limits:\n    maxLayoutWork: 1000000000000\n---\n'+upstreamCases.find(c=>c.id==='gantt-layout-work-100y').source,diagnostic:'configuration directives and front matter are disabled',keyword:'config',adaptation:'Upstream documented override negative control.'}
];
