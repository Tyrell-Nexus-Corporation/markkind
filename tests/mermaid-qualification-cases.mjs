// Qualification data. Expectations describe source semantics, not snapshots of engine output.
import { readFileSync } from 'node:fs';
export const pinned = { version: '13.0.0-alpha.3', commit: 'beaa8010fc218d7db123ec4084ca987964acf9c2', registrySHA256: 'e830042ccf190e87f6bc57a3423bf4a5d9e3310f0d9385a1d502d43bc2a5004f' };
// Keep the original reference corpus pinned; Info reports the running engine.
export const runtimeEngine = { version: '13.0.0', registrySHA256: 'df9c136986637f0ff9adc23cd7dcab57dfdc7ae20d20cc422fa924c85da51d5f' };
const engineVersion = runtimeEngine.version;
const originalFamilies = ['flowchart', 'sequence', 'class', 'state', 'er', 'pie', 'gantt'];
export const fence = source => '```mermaid\n' + source + '\n```\n';
const safeSyntaxCorpus=JSON.parse(readFileSync(new URL('./fixtures/mermaid-safe-syntax.json',import.meta.url),'utf8'));
const styleSyntaxCorpus=JSON.parse(readFileSync(new URL('./fixtures/mermaid-style-syntax.json',import.meta.url),'utf8'));
// An out-of-domain today marker never enters style validation. Keep its task around the real clock.
const dateStart=new Date(Date.now()-24*60*60*1000).toISOString().slice(0,10);
const withDateWindow=c=>c.dateWindow?{...c,source:c.source.replaceAll('__DATE_START__',dateStart)}:c;
export const safeSyntax=[...safeSyntaxCorpus.cases,...styleSyntaxCorpus.cases].map(c=>({
  ...withDateWindow(c),syntaxCase:true,
  ...(c.family==='info'?{version:engineVersion,labels:[engineVersion]}:{}),
  // Stable v13 preserves spaces in unquoted titles. Keep the alpha evidence intact.
  ...(c.id==='xy-title-only-default-data'?{title:'Default axes',labels:['Default axes',c.xTitle,c.yTitle]}:{})
}));
export const policySyntax=[...safeSyntaxCorpus.policyCases,...styleSyntaxCorpus.policyCases].map(c=>({...withDateWindow(c),policyCase:true,keyword:c.source.startsWith('---')?'config':c.source.split(/[\s:]/)[0]}));
export const representatives = [
  { id: 'flowchart', family: 'flowchart', source: 'flowchart LR\nA[Start] --> B{Ready}\nB -->|yes| C[Ship]\nB -->|no| D[Wait]\nD --> B', labels: ['Start','Ready','Ship','Wait','yes','no'], relations: [['Start','Ready'],['Ready','Ship'],['Ready','Wait'],['Wait','Ready']] },
  { id: 'sequence', family: 'sequence', source: 'sequenceDiagram\nparticipant A as Alice\nparticipant B as Bob\nA->>B: Request\nalt Available\nB-->>A: Reply\nelse Busy\nB-->>A: Retry\nend\nNote over A,B: Shared note', labels: ['Alice','Bob','Request','Available','Reply','Busy','Retry','Shared note'], messages: [['Alice','Bob','Request','->>'],['Bob','Alice','Reply','-->>'],['Bob','Alice','Retry','-->>']],
    fragments: [{kind:'alt',label:'Available',sections:[['Reply'],['Retry']],elseLabel:'Busy'}],
    notesAfter:'Retry', notePlacements: [['Shared note','over',['Alice','Bob']]] },
  { id: 'class', family: 'class', source: 'classDiagram\nAnimal <|-- Duck\nAnimal : +int age\nAnimal : +eat()\nDuck : +swim()\nDuck *-- Wing : owns', labels: ['Animal','Duck','Wing','age','eat','swim','owns'], relations: [['Animal','Duck','extension','source','solid'],['Duck','Wing','composition','source','solid','owns']], classes:[{id:'Animal',members:['+int age','+eat()']},{id:'Duck',members:['+swim()']}] },
  { id: 'state', family: 'state', source: 'stateDiagram-v2\n[*] --> Idle\nIdle --> Active : begin\nstate Active {\n[*] --> Running\nRunning --> Paused : hold\nPaused --> Running : resume\n}\nActive --> Done : finish\nDone --> [*]', labels: ['Idle','Active','Running','Paused','Done','begin','hold','resume','finish'], relations: [['Idle','Active'],['Running','Paused'],['Paused','Running'],['Active','Done']] },
  { id: 'er', family: 'er', source: 'erDiagram\nCUSTOMER ||--o{ ORDER : places\nCUSTOMER {\nint id PK\nstring name\n}\nORDER {\nint id PK\nint customer FK\n}', labels: ['CUSTOMER','ORDER','places','id','name','customer','PK','FK'], cardinalities: ['exactly-one','zero-or-more'], relationships:[['CUSTOMER','ORDER','onlyOne','zeroOrMore','identifying','places']], attributes:[{entity:'CUSTOMER',type:'int',name:'id',keys:['PK']},{entity:'CUSTOMER',type:'string',name:'name',keys:[]},{entity:'ORDER',type:'int',name:'id',keys:['PK']},{entity:'ORDER',type:'int',name:'customer',keys:['FK']}] },
  { id: 'pie', family: 'pie', source: 'pie showData\ntitle Orchard\n"Apples" : 60\n"Pears" : 30\n"Plums" : 10', labels: ['Orchard','Apples','Pears','Plums','60%','30%','10%'], proportions: [0.6,0.3,0.1],title:'Orchard',showData:true,slices:[['Apples',60],['Pears',30],['Plums',10]] },
  { id: 'gantt', family: 'gantt', source: 'gantt\ntitle Harbor plan\ndateFormat YYYY-MM-DD\naxisFormat %m-%d\ntodayMarker off\nsection Work\nDesign :design, 2026-01-01, 2d\nBuild :build, after design, 4d\nTest :test, after build, 2d', labels: ['Harbor plan','Work','Design','Build','Test'], durations: [2,4,2],ganttTitle:'Harbor plan',dateFormat:'YYYY-MM-DD',axisFormat:'%m-%d',todayMarker:null,ganttAutoTickHours:24,ganttSections:[['Work',['design','build','test']]],tasks:[{name:'Design',id:'design',start:'2026-01-01',duration:{value:2,unit:'d'}},{name:'Build',id:'build',after:['design'],duration:{value:4,unit:'d'}},{name:'Test',id:'test',after:['build'],duration:{value:2,unit:'d'}}] },
  { id: 'xy-orchard', family: 'xychart', source: readFileSync(new URL('./fixtures/mermaid-r4-xy.mmd',import.meta.url),'utf8').trimEnd(), labels: ['Orchard harvest','Season','Crates','Spring','Summer','Autumn','Picked','Target'], bars: [10,30,20], line: [30,10,30], categories: ['Spring','Summer','Autumn'], range: [0,40],title:'Orchard harvest',xTitle:'Season',yTitle:'Crates',series:[{kind:'bar',name:'Picked'},{kind:'line',name:'Target'}],reference: 'v13/docs/syntax/xychart.md', features: ['Title','XAxis','YAxis','Plot'] }
];
const body = {
  flowchart: ' LR\nA[Start] --> B[Finish]',
  sequence: '\nAlice->>Bob: Hello', class: '\nAnimal <|-- Duck\nAnimal : +eat()',
  state: '\n[*] --> Ready\nReady --> [*]', er: '\nCUSTOMER ||--o{ ORDER : places',
  pie: '\ntitle Fruit\n"Apple" : 3\n"Pear" : 2',
  gantt: '\ntitle Harbor schedule\ndateFormat YYYY-MM-DD\ntodayMarker off\nTask :2026-01-01, 1d',
  mindmap: '\n  root((Harbor))\n    Boats', architecture: '\nservice a(server)[Server]\nservice b(database)[Store]\na:R -- L:b',
  agentflow: ' TB\na[Alpha] --> b[Beta]', c4: '\nSystem(a, "Alpha")\nSystem(b, "Beta")\nRel(a, b, "calls")',
  kanban: '\n  todo[Todo]\n    a[Card]\n  done[Done]', info: '\nshowInfo',
  requirement: '\nrequirement harbor {\nid: 1\ntext: berth\nrisk: low\nverifymethod: test\n}',
  timeline: '\n2024 : Start\n2025 : Finish', gitGraph: '\ncommit id: "first"\ncommit id: "next"',
  journey: '\ntitle Harbor trip\nsection Sail\nDepart: 5: Alice', quadrantChart: '\nx-axis Low --> High\ny-axis Low --> High\nBoat: [0.3, 0.6]',
  sankey: '\n\nHarbor,Ocean,10', packet: '\n0-7: "Header"\n8-15: "Body"', xychart: '\nx-axis [Jan, Feb, Mar]\ny-axis 0 --> 40\nbar [10,30,20]',
  block: '\ncolumns 2\nA["Alpha"] B["Beta"]\nA --> B', eventmodeling: '\ntf 01 ui Cart\ntf 02 cmd AddItem\ntf 03 evt Added',
  treeView: '\nroot/\n└─ file.txt', radar: '\naxis A,B,C\ncurve boat{1,2,3}', ishikawa: '\nProblem\nCause A',
  treemap: '\n"Fruit"\n  "Apples": 40\n  "Pears": 25', railroad: '\ndigit = terminal("0") ;',
  venn: '\nset A\nset B\nunion A, B', wardley: '\ncomponent A [0.5, 0.5]', cynefin: '\ncomplex\n"Research"\nclear\n"Standard"',
  usecase: '\nactor Customer("Customer")\nLogin[Sign in]\nCustomer --> Login'
};
const expectations = {
  flowchart:{labels:['Start','Finish'],relations:[['Start','Finish']],direction:'LR',nodeShapes:{Start:'rect',Finish:'rect'}},
  sequence:{labels:['Alice','Bob','Hello'],messages:[['Alice','Bob','Hello','->>']]},
  class:{labels:['Animal','Duck','eat'],relations:[['Animal','Duck','extension','source','solid']],classes:[{id:'Animal',members:['+eat()']}]},
  state:{labels:['Ready'],nodeShapes:{Ready:'rounded'},stateTerminals:[{kind:'start',node:'Ready'},{kind:'end',node:'Ready'}]},
  er:{labels:['CUSTOMER','ORDER','places'],relationships:[['CUSTOMER','ORDER','onlyOne','zeroOrMore','identifying','places']]},
  pie:{labels:['Fruit','Apple','Pear'],proportions:[.6,.4],title:'Fruit',showData:false,slices:[['Apple',3],['Pear',2]]},
  gantt:{labels:['Harbor schedule','Task'],ganttTitle:'Harbor schedule',dateFormat:'YYYY-MM-DD',todayMarker:null,ganttAutoTickHours:3,tasks:[{name:'Task',start:'2026-01-01',duration:{value:1,unit:'d'}}]},
  xychart:{labels:['Jan','Feb','Mar'],bars:[10,30,20],categories:['Jan','Feb','Mar'],range:[0,40],title:null},
  quadrantChart:{labels:['Low','High','Boat'],points:[['Boat',.3,.6]],axes:{x:['Low','High'],y:['Low','High']}},
  radar:{labels:['A','B','C','boat'],radarValues:[1,2,3],axes:[['A','A'],['B','B'],['C','C']],curves:[{id:'boat',entries:[1,2,3]}],graticule:'circle',showLegend:true,ticks:5,min:0,max:3},
  sankey:{labels:['Harbor','Ocean'],flows:[['Harbor','Ocean',10]]},
  treemap:{labels:['Fruit','Apples','Pears','40','25'],leaves:[['Apples',40],['Pears',25]]},
  venn:{labels:['A','B'],sets:['A','B']},
  mindmap:{labels:['Harbor','Boats'],mindmapNodes:[{id:'root',label:'Harbor',shape:'circle',parent:null},{id:'Boats',label:'Boats',shape:'default',parent:'root'}]},timeline:{labels:['2024','2025','Start','Finish']},gitGraph:{labels:['first','next','main'],ocr:'main'},
  journey:{labels:['Harbor trip','Sail','Depart','Alice'],scores:[['Depart',5]],tasks:[{name:'Depart',section:'Sail',score:5,actors:['Alice']}]},kanban:{labels:['Todo','Card','Done']},treeView:{labels:['root','file.txt']},
  architecture:{labels:['Server','Store']},agentflow:{labels:['Alpha','Beta'],relations:[['Alpha','Beta']]},c4:{labels:['Alpha','Beta','calls'],relations:[['Alpha','Beta']],ocr:'calls'},
  requirement:{labels:['harbor','berth','ID: 1','Risk: Low','Verification: Test'],requirements:[{kind:'requirement',name:'harbor',id:'1',text:'berth',risk:'low',verifyMethod:'test'}],requirementElements:[],requirementRelations:[]},block:{labels:['Alpha','Beta'],relations:[['Alpha','Beta']]},usecase:{labels:['Customer','Sign in'],actors:[{id:'Customer',label:'Customer',type:'normal'}],useCases:[{id:'Login',label:'Sign in',shape:'rect'}],usecaseRelations:[{from:'Customer',to:'Login',arrowType:'point'}]},
  packet:{labels:['Header','Body'],packetFields:[['Header',0,7],['Body',8,15]]},
  eventmodeling:{labels:['Cart','AddItem','Added'],frames:['Cart','AddItem','Added'],eventFrames:[{id:'01',keyword:'ui',name:'Cart',sources:[]},{id:'02',keyword:'cmd',name:'AddItem',sources:[],inferredFromPrevious:true},{id:'03',keyword:'evt',name:'Added',sources:[],inferredFromPrevious:true}],entities:[],dataBlocks:[],gwts:[],absentRelations:[['01','03']]},
  ishikawa:{labels:['Problem','Cause A'],effect:{label:'Problem'},causes:[{label:'Cause A',parent:null,children:[]}]},railroad:{labels:['digit','0'],railroadTerminal:'0',railroadRules:[{name:'digit',tree:['terminal','0']}]},
  wardley:{labels:['A'],wardleyNodes:[['A',.5,.5]]},cynefin:{labels:['Research','Standard'],domains:[{domain:'complex',items:['Research']},{domain:'clear',items:['Standard']}],transitions:[]},info:{labels:[engineVersion],version:engineVersion,showInfo:true}
};
const baselineRules={
  flowchart:['headerDir','Chain','plainNode','Link'],agentflow:['headerDir','Chain','plainNode','Link'],
  sequence:['Header','Message'],class:['Header','Relation','MemberStatement'],state:['Header','Transition','end'],er:['Header','Relationship','endpoint'],
  pie:['Header','Title','Slice'],gantt:['Header','Setting','Title','Task'],xychart:['Header','XAxis','YAxis','Plot'],
  quadrantChart:['Header','Axis','AxisEnd','Point'],radar:['Header','Axis','Curve','NumberEntry'],sankey:['Link'],treemap:['Header','Section','Leaf'],venn:['Set','Union'],
  mindmap:['Node'],timeline:['Header','Period','Event'],gitGraph:['Header','Commit'],journey:['Header','Title','Section','Task'],kanban:['Item'],treeView:['Header','Node'],
  architecture:['Header','Service','Edge'],c4:['Element','Relation'],requirement:['Header','Requirement'],block:['Columns','Sized','Edge','Block'],usecase:['Header','Actor','Declaration','Relation','Source','Target'],
  packet:['Header','Field'],eventmodeling:['Header','Frame'],ishikawa:['Node'],railroad:['Header','Rule'],wardley:['Header','Component'],cynefin:['Header','Domain','Item'],info:['Header']
};
// One row per detection entry; keyword expansions include documented aliases.
const entries = [
  ['flowchart','flowchart-elk',['flowchart-elk']], ['mindmap','mindmap',['mindmap']],
  ['architecture','architecture',['architecture-beta']], ['agentflow','agentflow',['agentflow-beta']],
  ['c4','c4',['C4Context','C4Container','C4Component','C4Dynamic','C4Deployment']],
  ['kanban','kanban',['kanban']], ['class','classDiagram',['classDiagram','classDiagram-v2']],
  ['er','er',['erDiagram']], ['gantt','gantt',['gantt']], ['info','info',['info']], ['pie','pie',['pie']],
  ['requirement','requirement',['requirementDiagram']], ['sequence','sequence',['sequenceDiagram']],
  ['flowchart','swimlane',['swimlane-beta']], ['flowchart','flowchart-v2',['graph','flowchart']],
  ['timeline','timeline',['timeline']], ['gitGraph','gitGraph',['gitGraph','gitGraph:','gitGraph TB:']],
  ['state','stateDiagram',['stateDiagram','stateDiagram-v2']], ['journey','journey',['journey']],
  ['quadrantChart','quadrantChart',['quadrantChart']], ['sankey','sankey',['sankey','sankey-beta']],
  ['packet','packet',['packet','packet-beta']], ['xychart','xychart',['xychart','xychart-beta']],
  ['block','block',['block','block-beta']], ['eventmodeling','eventmodeling',['eventmodeling']],
  ['treeView','treeView',['treeView-beta']], ['radar','radar',['radar-beta','radar-beta:','radar-beta :']],
  ['ishikawa','ishikawa',['ishikawa','ishikawa-beta']], ['treemap','treemap',['treemap','treemap-beta']],
  ['railroad','railroad',['railroad-beta']], ['railroad','railroadEbnf',['railroad-ebnf-beta']],
  ['railroad','railroadAbnf',['railroad-abnf-beta']], ['railroad','railroadPeg',['railroad-peg-beta']],
  ['venn','venn',['venn-beta']], ['wardley','wardley',['wardley-beta']], ['cynefin','cynefin',['cynefin-beta','cynefin-beta:']],
  ['usecase','usecase',['usecase-beta']]
];
export const inventory = entries.flatMap(([family,detection,aliases]) => aliases.map(keyword => ({
  id: keyword, family, detection, keyword,
  ...expectations[family],
  ...(family==='gitGraph'?{direction:keyword==='gitGraph TB:'?'TB':'LR'}:{}),
  ...(family==='c4'?{header:keyword}:{}),
  features:baselineRules[family],
  source: keyword + (detection === 'railroadEbnf' ? '\ndigit = "0" ;' : detection === 'railroadAbnf' ? '\ndigit = "0" ;' : detection === 'railroadPeg' ? '\ndigit <- "0" ;' : body[family]),
  // Required support never depends on the application's imported plugin set.
  expected: 'rendered',
  reference: `v13/docs/syntax/${family === 'gitGraph' ? 'gitgraph' : family === 'treeView' ? 'treeview' : family === 'quadrantChart' ? 'quadrant' : detection.startsWith('railroad') ? keyword.replace('-beta','') : family}.md`
})));
export const syntax = [
  ...representatives.map(r => ({...r, expected:'rendered'})),
  ...safeSyntax,
  ...[false,true].flatMap(horizontal=>[
    {name:'positive',bars:[10,30,20],range:[0,30]},
    {name:'negative',bars:[-10,-30,-20],range:[-30,0]},
    {name:'mixed',bars:[-10,30,20],range:[-10,30]}
  ].map(({name,bars,range})=>({id:'xy-auto-'+name+(horizontal?'-horizontal':''),family:'xychart',expected:'rendered',horizontal,range,bars,categories:['First','Middle','Last'],labels:['Automatic bar range','First','Middle','Last'],title:'Automatic bar range',reference:'v13/docs/syntax/xychart.md',features:['Header','XAxis','YAxis','Plot'],source:`xychart${horizontal?' horizontal':''}\ntitle "Automatic bar range"\nx-axis [First, Middle, Last]\nbar [${bars.join(',')}]`}))),
  ...[false,true].flatMap(horizontal=>[
    {name:'mixed',range:[-40,40],bars:[-20,0,30],line:[10,-30,20]},
    {name:'positive-domain',range:[10,40],bars:[10,30,20],line:[30,10,30]},
    {name:'negative-domain',range:[-40,-10],bars:[-10,-30,-20],line:[-30,-10,-30]}
  ].map(({name,range,bars,line})=>({id:'xy-'+name+(horizontal?'-horizontal':''),family:'xychart',expected:'rendered',horizontal,range,bars,line,categories:['First','Middle','Last'],labels:['XY values','First','Middle','Last','Amount','Bars','Line'],title:'XY values',yTitle:'Amount',series:[{kind:'bar',name:'Bars'},{kind:'line',name:'Line'}],reference:'v13/docs/syntax/xychart.md',features:['Orientation','XAxis','YAxis','Plot'],source:`xychart${horizontal?' horizontal':''}\ntitle "XY values"\nx-axis [First, Middle, Last]\ny-axis "Amount" ${range[0]} --> ${range[1]}\nbar "Bars" [${bars.join(',')}]\nline "Line" [${line.join(',')}]`}))),
  { id:'flow-groups', family:'flowchart', source:'flowchart TB\nsubgraph Harbor\nA[Arrival] --> B[Berth]\nend\nB --> C[Depart]', labels:['Harbor','Arrival','Berth','Depart'], relations:[['Arrival','Berth'],['Berth','Depart']],subgraphs:[{id:'Harbor',title:'Harbor',members:['Arrival','Berth'],direction:'TB'}],expected:'rendered' },
  { id:'quoted-unicode', family:'flowchart', source:'flowchart LR\nA["Café 日本語 שלום"] --> B["A quoted label with spaces"]', labels:['Café 日本語 שלום','A quoted label with spaces'], relations:[['Café 日本語 שלום','A quoted label with spaces']],direction:'LR',expected:'rendered' },
  { id:'multiline-note', family:'sequence', source:'sequenceDiagram\nAlice->>Bob: First line<br/>Second line\nNote over Alice,Bob: A long explanatory note about the harbor', labels:['Alice','Bob','First line','Second line','A long explanatory note about the harbor'], expected:'rendered',
    messages:[['Alice','Bob','First line Second line','->>']],messageLines:{'First line Second line':['First line','Second line']},
    notesAfter:'First line Second line',notePlacements:[['A long explanatory note about the harbor','over',['Alice','Bob']]] },
  { id:'class-generics', family:'class', source:'classDiagram\nclass Box {\n+List~String~ names\n+get() String\n}', labels:['Box','names','get'], classes:[{id:'Box',members:['+List~String~ names','+get() String']}], expected:'rendered' },
  { id:'minimal-flow', family:'flowchart', source:'flowchart LR\nSolo', labels:['Solo'],nodeShapes:{Solo:'rect'},expected:'rendered' },
  { id:'flow-direction-br',family:'flowchart',source:'flowchart BR\nA[Alpha] --> B[Beta]',labels:['Alpha','Beta'],relations:[['Alpha','Beta']],direction:'TB',expected:'rendered',reference:'v13/docs/syntax/flowchart.md',features:['headerDir'] },
  ...[['<','RL'],['>','LR'],['^','BT'],['v','TB']].map(([token,direction])=>({id:'agentflow-symbol-'+direction,family:'agentflow',source:`agentflow-beta ${token}\na[Alpha] --> b[Beta]`,labels:['Alpha','Beta'],relations:[['Alpha','Beta']],headerDirection:direction,expected:'rendered',reference:'v13/docs/syntax/agentflow.md',features:['headerDir']})),
  ...['LR','RL','TB','BT'].map(laneDirection=>({id:'swimlane-lanes-'+laneDirection,family:'flowchart',source:`swimlane-beta ${laneDirection}\nsubgraph first[Arrivals]\nA[Arrive] --> B[Register]\nend\nsubgraph second[Departures]\nC[Check] --> D[Leave]\nend\nB --> C`,labels:['Arrivals','Departures','Arrive','Register','Check','Leave'],relations:[['Arrive','Register'],['Check','Leave'],['Register','Check']],laneDirection,swimlanes:[{label:'Arrivals',members:['Arrive','Register']},{label:'Departures',members:['Check','Leave']}],expected:'rendered',reference:'v13/docs/syntax/flowchart.md',features:['headerDir','Subgraph']})),
  ...['basis','bumpX','bumpY','cardinal','catmullRom','linear','monotoneX','monotoneY','natural','step','stepAfter','stepBefore','rounded'].map(curve=>({id:'flow-nonlinear-'+curve,family:'flowchart',source:`flowchart LR\nA[Source] --> B[Middle] --> C[Target]\nA --> C\nlinkStyle 2 interpolate ${curve}`,labels:['Source','Middle','Target'],relations:[['Source','Middle'],['Middle','Target'],['Source','Target']],curvedEdge:{from:'Source',to:'Target',curve},expected:'rendered',reference:'v13/docs/syntax/flowchart.md',features:['LinkStyle']})),
  ...['flowchart LR','sequenceDiagram','classDiagram','stateDiagram-v2','erDiagram','pie','gantt'].map((source,i)=>({id:'empty-'+originalFamilies[i],family:originalFamilies[i],source,expected:'bounded'}))
];
export function stressCases() {
  const rows=[];
  const add=(id,source,bound,requested,limit)=>rows.push({id,source,bound,requested,limit,expected:'bounded'});
  for(const n of [8191,8192,8193])add('source-'+n,('flowchart LR\nA-->B\n%% ').padEnd(n,'x'),'source',n,8192);
  for(const n of [255,256,257]){
    add('nodes-'+n,'flowchart LR\n'+Array.from({length:n},(_,i)=>'A'+i).join('\n'),'nodes',n,256);
    add('edges-'+n,'flowchart LR\n'+Array.from({length:n},()=> 'A-->B').join('\n'),'edges',n,256);
  }
  for(const n of [15,16,17])add('depth-'+n,'flowchart TB\n'+Array.from({length:n},(_,i)=>`subgraph S${i}\n`).join('')+'A[Bottom]\n'+Array(n).fill('end').join('\n'),'depth',n,16);
  add('dense-cycle','flowchart LR\n'+Array.from({length:15},(_,i)=>Array.from({length:15},(_,j)=>`N${i}-->N${j}`).join('\n')).join('\n'),'actual-work',225,256);
  add('long-label','flowchart LR\nA["'+('harbor '.repeat(180)).trim()+'"] --> B[End]','actual-work',1260,8192);
  // Finite LCG mutations, 24 cases; one changed grammar token per original representative.
  let seed=0x4d45524d;
  const tokens=['-->','->>','{','}',':','"','[',']','end','after'];
  for(let i=0;i<24;i++){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    const base=representatives[i%representatives.length].source, token=tokens[seed%tokens.length];
    const at=base.indexOf(token), source=at<0?base+'\n'+token:base.slice(0,at)+token+token+base.slice(at+token.length);
    rows.push({id:'mutation-'+i,source,expected:'bounded',seed:0x4d45524d,mutation:token});
  }
  return rows;
}

// Target rules come from the frozen upstream grammar, never from enabled plugins or passing tests.
// Fixtures name the grammar rule (left of @), not the potentially shared AST type.
export const syntaxContract = [...new Set(inventory.map(c=>c.reference))].flatMap(reference=>{
  const text=readFileSync(new URL('./fixtures/upstream/mermaid-'+pinned.version+'/'+reference,import.meta.url),'utf8');
  const family=inventory.find(c=>c.reference===reference).family;
  return [...text.matchAll(/^([A-Za-z][\w]*)\s+@\w+\s*=([\s\S]*?);$/gm)].map(m=>({
    id:reference.split('/').at(-1).replace('.md','')+':'+m[1],family,rule:m[1],reference,line:text.slice(0,m.index).split('\n').length,grammar:m[0]
  }));
});
export function featureCoverage(cases=[...inventory,...syntax]) {
  return syntaxContract.map(feature=>({...feature,fixtures:cases.filter(c=>c.reference===feature.reference&&c.features?.includes(feature.rule)).map(c=>c.id),negativeControls:policySyntax.filter(c=>c.reference===feature.reference&&c.features?.includes(feature.rule)).map(c=>c.id)}));
}
export function selectRequiredCases(cases, requested) {
  if (!requested.length) return cases;
  if (new Set(requested).size !== requested.length) throw new Error('Duplicate Mermaid case IDs');
  const unknown=requested.filter(id=>!cases.some(c=>c.id===id));
  if (unknown.length) throw new Error('Unknown Mermaid case IDs in this scope (exact IDs required): '+unknown.join(', '));
  return cases.filter(c=>requested.includes(c.id));
}
