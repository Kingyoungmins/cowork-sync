// src/version.ts
var PLUGIN_VERSION = "0.2.0-preview";

// viz-asset:app.js
var app_default = '"use strict";(()=>{var _a=/[\\uD800-\\uDBFF](?![\\uDC00-\\uDFFF])|(?<![\\uD800-\\uDBFF])[\\uDC00-\\uDFFF]/g,wa=/\\r\\n|[\\r\\n\\u{85}\\u{2028}\\u{2029}]/gu,Aa=/(?!\\n)[\\p{Cc}\\p{Cf}\\p{Default_Ignorable_Code_Point}\\u{E0000}-\\u{E007F}]/gu,ya=/[\\u{1B}\\u{90}\\u{98}\\u{9B}\\u{9D}\\u{9E}\\u{9F}]/u,ka=/^(?:\\s*\\/\\S*)+\\s*/u,Zo="javascript|vbscript|data|blob|file|mailto",Ia=new RegExp(String.raw`(?<![A-Za-z0-9])(?:${Zo}):\\S*`,"giu"),Sa=/(?<![A-Za-z0-9+.-])[A-Za-z0-9+.-]*:\\/\\/\\S*/gu,Ea=/[-\\u{2010}-\\u{2015}\\u{2212}\\u{FE58}\\u{FE63}\\u{FF0D}]{3,}/gu,To="[link removed]",Ra="＜",va="＞",Oa="—",Fo=27,Ma=7,Ca=156;function No(t,e){for(;e<t.length&&t.charCodeAt(e)>=48&&t.charCodeAt(e)<=63;)e++;for(;e<t.length&&t.charCodeAt(e)>=32&&t.charCodeAt(e)<=47;)e++;return e<t.length&&t.charCodeAt(e)>=64&&t.charCodeAt(e)<=126&&e++,e}function Do(t,e){for(;e<t.length;){let n=t.charCodeAt(e);if(n===Ma||n===Ca)return e+1;if(n===Fo)return t.charCodeAt(e+1)===92?e+2:e;e++}return e}function xa(t){if(!ya.test(t))return t;let e=[],n=0,o=0;for(;o<t.length;){let r=t.charCodeAt(o),s=-1;if(r===Fo){let a=t.charCodeAt(o+1);if(a===91)s=No(t,o+2);else if(a===93||a===80||a===88||a===94||a===95)s=Do(t,o+2);else{let i=o+1;for(;i<t.length&&t.charCodeAt(i)>=32&&t.charCodeAt(i)<=47;)i++;s=i<t.length&&t.charCodeAt(i)>=48&&t.charCodeAt(i)<=126?i+1:o+1}}else r===155?s=No(t,o+1):(r===157||r===144||r===152||r===158||r===159)&&(s=Do(t,o+1));if(s<0){o++;continue}e.push(t.slice(n,o)),o=s,n=s}return e.push(t.slice(n)),e.join("")}function Bo(t,e){let n=xa(t.replace(_a,""));n=n.replace(wa,`\n`).replace(Aa,"").normalize("NFC");let o=e==="claude"?`\n`:e==="notification"||e==="viz"?" ":"";return n=n.split(`\n`).map(r=>r.replace(ka,"")).join(o),n=n.normalize("NFC"),n=n.replace(/</g,Ra).replace(/>/g,va),n=n.replace(Ia,To).replace(Sa,To),(e==="notification"||e==="viz")&&(n=n.replace(Ea,Oa)),n}var Mn=Object.freeze({name:20,label:80,path:80,note:280,branch:80,room:40,card:400,tooltip:200,plaque:16,caption:120,version:20}),La=64,Ta=Object.freeze(Object.fromEntries(Object.keys(Mn).map(t=>[t,t==="name"?La:4*Mn[t]]))),Po=4,Na=new Set(["path","plaque","label"]),Da=new RegExp(String.raw`^(?:${Zo}):`,"iu"),Vo="…",zo=new Intl.Segmenter("en",{granularity:"grapheme"}),Ho=new RegExp("\\\\p{M}","u");function Uo(t){let e=!1,n=[];for(let{segment:o}of zo.segment(t)){if(o.length<=Po){n.push(o);continue}let r=0,s="";for(let a of o){if(Ho.test(a)&&++r>Po){e=!0;continue}s+=a}n.push(s)}return e?n.join(""):null}function Pa(t){if(!Ho.test(t))return t;let e=t;for(let n=Uo(e);n!==null;n=Uo(e))e=n;return e}function On(t,e,n,o,r){let s=0,a=0;for(let i=e;i>=0&&i<t.length&&s<o;i+=n){let u=t[i].length;if(a+u>r)break;a+=u,s+=1}return{n:s,units:a}}function Cn(t,e){let n=Mn[e],o=Ta[e],r=Pa(t);if(r.length<=n)return r;let s=Array.from(zo.segment(r),h=>h.segment);if(s.length<=n&&r.length<=o)return r;let a=n-1,i=o-1;if(!Na.has(e))return s.slice(0,On(s,0,1,a,i).n).join("")+Vo;let u=On(s,0,1,Math.floor(a/2),Math.floor(i/2)),f=On(s,s.length-1,-1,a-u.n,i-u.units),c=s.length-f.n;for(;c<s.length&&Da.test(s.slice(c).join(""));)c+=1;return s.slice(0,u.n).join("")+Vo+s.slice(c).join("")}var qe=Object.freeze(["en","ko","zh-CN","ja","fr","es"]),Va=Object.freeze({terminal:null,slash:4e3,systemMessage:1050,notification:120,json:null,log:null,viz:400}),Ua={terminal:"terminal",slash:"terminal",systemMessage:"terminal",notification:"notification",json:"terminal",log:"log",viz:"viz"},Za={name:"name",path:"path",label:"label",id:"label",note:"note",text:"card"},Fa=new Set(["name","path","label","id","n","dur","cmd","reason","note","code","text","url"]),Go=/^[A-Z][A-Z0-9_]{2,47}$/,Ba=/^http:\\/\\/127\\.0\\.0\\.1:[1-9][0-9]{0,4}\\/#k=[0-9a-f]{64}$/;var za=/\\{([a-z][a-z0-9_]*)\\}/g,Ha=/[\\p{Cc}\\p{Cf}]/gu,ja="[link removed]",Ke="?",Ka=new Intl.Segmenter("en",{granularity:"grapheme"});var st=(t,e)=>Object.prototype.hasOwnProperty.call(t,e)?t[e]:void 0;function qa(t){if(typeof t!="object"||t===null||typeof t.text!="string")return!1;let e=t;return!(e.params!==void 0&&(typeof e.params!="object"||e.params===null||!Object.values(e.params).every(n=>typeof n=="string"&&Fa.has(n)))||e.plural!==void 0&&typeof e.plural!="string"||e.forms!==void 0&&(typeof e.forms!="object"||e.forms===null||!Object.values(e.forms).every(n=>typeof n=="string")))}var jo=new Map,Ko=new Map;function Ga(t){let e=jo.get(t);return e===void 0&&(e=new Intl.NumberFormat(t),jo.set(t,e)),e}function $a(t){let e=Ko.get(t);return e===void 0&&(e=new Intl.PluralRules(t),Ko.set(t,e)),e}var Bt=t=>typeof t=="number"&&Number.isFinite(t);function Wa(t,e){let{e:n}=t;if(n.plural===void 0||n.forms===void 0)return n.text;let o=st(e,n.plural);if(!Bt(o))return n.text;let r=st(n.forms,$a(t.lang).select(o))??st(n.forms,"other");return typeof r=="string"?r:n.text}function Xa(t,e){let n=Math.round(e/1e3),o=Math.round(e/6e4),[r,s]=n<60?["UI_DUR_S",n]:o<60?["UI_DUR_MIN",o]:["UI_DUR_H",Math.round(e/36e5)],a=t.look(t.lang,r);return a===null?Ke:vt(t,a,{n:s},1)}function Ya(t,e,n,o,r){let s=e.params===void 0?void 0:st(e.params,o),a=st(n,o);switch(s){case"n":return Bt(a)?Ga(t.lang).format(a):Ke;case"dur":return Bt(a)&&a>=0?Xa(t,a):Ke;case"reason":{if(r>0||typeof a!="string"||!t.reasons.has(a))return Ke;let i=t.look(t.lang,a);return i===null?Ke:vt(t,i,n,r+1)}case"url":return t.channel==="terminal"&&typeof a=="string"&&Ba.test(a)?a:ja;case"cmd":return typeof a=="string"?a.replace(Ha,""):Ke;case"code":return typeof a=="string"&&Go.test(a)?a:Ke;case"name":case"path":case"label":case"id":case"note":case"text":return typeof a!="string"&&!Bt(a)?Ke:Cn(Bo(String(a),Ua[t.channel]),Za[s]);default:return Ke}}function vt(t,e,n,o){return Wa(e,n).replace(za,(r,s)=>Ya(t,e.e,n,s,o))}function qo(t){let e=t.look(t.lang,"UI_INTERNAL_ERROR");return e===null?Ke:vt(t,e,{},1)}var Ja=t=>{let e=0;for(let n of Ka.segment(t))e+=1;return e};function Qa(t,e,n,o,r,s){let a={look:t,reasons:e,channel:r,lang:s},i=t(s,n),u=i===null?qo(a):vt(a,i,o,0);if(r==="viz")return Cn(u,"card");let f=Va[r];if(f===null||Ja(u)<=f)return u;let c=t(s,"UI_TEXT_TOO_LONG");return c===null?qo(a):vt(a,c,{code:n},1)}function $o(t,e,n,o,r,s){let a=(u,f)=>{let c=st(t,u),h=typeof c=="object"&&c!==null?st(c,f):void 0;return qa(h)?{e:h,lang:u}:null};return Qa((u,f)=>Go.test(f)?a(u,f)??a("en",f):null,e,n,o,r,s)}var _=16,Ht=3,zt=7,jt=10,Ot=4,Kt=21,Wo=16;var tr=6;var nr=4,or="…",Tn="⌂",Fe=0,ge=Object.freeze({x:1,y:0}),rr=17,sr=20,ar=1,lr=2,el={x:18,y:3},tl=[{x:16,y:3},{x:17,y:3},{x:19,y:3},{x:20,y:3}],Xo=[{x:0,y:1},{x:0,y:2},{x:0,y:3},{x:1,y:2},{x:1,y:3}],Yo=8,xn=3,Ln=3;function nl(t){return Object.freeze({ordinal:t.ordinal,key:t.key,kind:t.kind,zone:t.zone,cell:t.cell,slot:t.slot,path:t.path,lockbox:t.lockbox??!1,first:t.first})}var Xc=nl({ordinal:Fe,key:Tn,kind:"big_table",zone:null,cell:null,slot:null,path:null,first:0});var Jo=":";function Qo(t){return t.split("/").map(e=>e.startsWith(Jo)?e.slice(Jo.length):e).join("/")}function ol(t){let e=0;for(let n of t.zones)e+=n.cells.length;return e}function et(t){return{w:Kt,h:Ot+jt*Math.ceil(ol(t)/Ht)}}function ir(t){if(!Number.isSafeInteger(t)||t<0)throw new RangeError(`homeTile: not a home spot ${t}`);if(t<Wo)return{x:2+2*(t%Yo),y:1+Math.floor(t/Yo)};let e=Xo[(t-Wo)%Xo.length];return{x:e.x,y:e.y}}function mt(t){return{x:zt*(t%Ht),y:Ot+jt*Math.floor(t/Ht)}}function rl(t,e){let n=mt(t);return{x:n.x+xn*(e%2),y:n.y+1+Ln*Math.floor(e/2)}}function Le(t,e){let n=Number.isSafeInteger(e)&&e>=0?t.desks[e]:void 0;if(n===void 0)throw new RangeError(`deskTiles: no desk ${e}`);if(n.kind==="big_table"){let s=[];for(let a=ar;a<=lr;a++)for(let i=rr;i<=sr;i++)s.push({x:i,y:a});return{desk:s,chair:{...el},visitors:tl.map(a=>({...a}))}}if(n.cell===null||n.slot===null)throw new RangeError(`deskTiles: desk ${e} has no slot`);let{x:o,y:r}=rl(n.cell,n.slot);return{desk:[{x:o,y:r},{x:o+1,y:r}],chair:{x:o,y:r+1},visitors:[{x:o+1,y:r+1},{x:o+2,y:r+1},{x:o,y:r+2},{x:o+1,y:r+2}]}}var er=new WeakMap;function sl(t){let e=er.get(t);if(e!==void 0&&e.n===t.length)return e.slots;let n=new Set;for(let o of t)o.cell!==null&&o.slot!==null&&n.add(o.cell*tr+o.slot);return er.set(t,{n:t.length,slots:n}),n}function gt(t,e){let{x:n,y:o}=e;if(!Number.isSafeInteger(n)||!Number.isSafeInteger(o)||n<0||o<0||n>=Kt||o>=et(t).h)return!0;if(o===0)return n!==ge.x;if(o<Ot)return n>=rr&&n<=sr&&o>=ar&&o<=lr;let r=n%zt,s=(o-Ot)%jt;if(s===0||r===zt-1)return!1;let a=s-1;if(a%Ln!==0||r%xn===2)return!1;let i=Math.floor(n/zt)+Ht*Math.floor((o-Ot)/jt),u=Math.floor(r/xn)+2*Math.floor(a/Ln);return sl(t.desks).has(i*tr+u)}function Nn(t){if(t.kind==="file"){let e=t.path??Qo(t.key);return e.slice(e.lastIndexOf("/")+1)}return t.kind==="folder"?Qo(t.key.endsWith("/")?t.key.slice(0,-1):t.key):null}function cr(t,e){return e!==null&&t.first>e.height}var al=["room_open","person_enter","person_respawn","pet_poof","claim_release","person_badge","person_exit","pet_spawn","publish","room_sign","person_freeze","person_thaw","person_slowed","room_badge","person_bang","conflict","box","claim_take","claim_move","claim_stale","claim_reserve","grant_start","grant_end","request_open","request_status","answer","note","person_absent","save","person_ghost","person_unghost","pose_relaxed"];var Jc=Object.freeze([...al]);function q(t){return"peer"in t?`p:${t.peer}`:`s:${t.seat}`}function Oe(t,e){return t.height!==e.height?t.height<e.height?-1:1:t.sub!==e.sub?t.sub<e.sub?-1:1:t.k!==e.k?t.k<e.k?-1:1:0}function Pn(t,e){let n=t.homeOrder.indexOf(e);return n>=0?n:t.homeOrder.length}function ll(t){let e={requestsFrom:new Map,newestHeld:new Map,stoolDesks:new Map,petsOf:new Map};for(let[n,o]of t.requests)Dn(e.requestsFrom,q(o.from),{id:n,holder:o.holder,desk:o.desk});for(let n of t.claims.values()){if(!n.stale){let o=e.newestHeld.get(n.seat);(o===void 0||Oe(n.at,o.at)>0)&&e.newestHeld.set(n.seat,{desk:n.desk,at:n.at})}n.grantee!==null&&il(e.stoolDesks,q(n.grantee),n.desk)}for(let[n,o]of t.pets)o.live&&Dn(e.petsOf,o.owner,[n,o]);return e}function Dn(t,e,n){let o=t.get(e);o===void 0?t.set(e,[n]):o.push(n)}function il(t,e,n){let o=t.get(e);o===void 0?t.set(e,new Set([n])):o.add(n)}var qt=t=>"peer"in t?{peer:t.peer}:{seat:t.seat},dr=(t,e)=>q(t)===q(e);function cl(t){return t.at==="home"||t.at==="behind"?null:t.desk}function fr(t,e,n,o){if(n!==null&&e.has(n))return n;if(o!==null&&e.has(o))return o;let r=null,s=-1/0;for(let a of e){let i=t.desks.get(a)?.lastEvent??-1;(r===null||i>s||i===s&&a<r)&&(r=a,s=i)}return r}function hr(t,e,n,o){let r=t.requestsFrom.get(e);if(r===void 0)return null;if(o!==null&&o.actor===e&&o.kind==="face"){let s=r.find(a=>a.id===o.request);if(s!==void 0)return{at:"facing",actor:qt(s.holder),desk:s.desk}}if(n.at==="facing"){let s=n,a=r.find(i=>i.desk===s.desk&&dr(i.holder,s.actor));if(a!==void 0)return{at:"facing",actor:qt(a.holder),desk:a.desk}}return null}function ul(t,e,n,o,r){if(!o.live)return{place:{at:"behind",peer:o.owner}};let s=q({seat:n}),a=hr(e,s,o.place,r);if(a!==null)return{place:a};let i=e.newestHeld.get(n);if(i!==void 0)return{desk:i.desk};let u=e.stoolDesks.get(s);return u!==void 0?{place:{at:"stool",desk:fr(t,u,r!==null&&r.actor===s&&r.kind==="stool"?r.desk:null,o.place.at==="stool"?o.place.desk:null)}}:o.lastDesk!==null?{desk:o.lastDesk}:{place:{at:"behind",peer:o.owner}}}function dl(t,e,n,o,r,s,a){let i={place:{at:"home",spot:Pn(n,o)}};if(r.absent||r.ghost)return i;let u=hr(e,q({peer:o}),r.place,a);if(u!==null)return{place:u};let f=e.petsOf.get(o)??[];if(r.lastPublish!==null&&r.lastDesk!==null){let c=r.lastPublish;if(f.every(([,h])=>h.lastClaimOp===null||Oe(c,h.lastClaimOp)>0))return{desk:r.lastDesk}}if(f.some(([c])=>e.newestHeld.has(c))){let c=new Map;for(let[w]of f){let g=s.get(q({seat:w})),k=g===void 0?null:"desk"in g?g.desk:g.place.at==="stool"?g.place.desk:null;k!==null&&c.set(k,(c.get(k)??0)+1)}let h=0;for(let w of c.values())w>h&&(h=w);if(h>0){let w=new Set([...c.keys()].filter(g=>c.get(g)===h));return{place:{at:"beside",desk:fr(t,w,null,r.place.at==="beside"?r.place.desk:null)}}}}return i}function fl(t,e){let n=new Map;for(let o of t.claims.values()){if(o.stale||o.desk!==e)continue;let r=n.get(o.seat);(r===void 0||Oe(o.at,r)>0)&&n.set(o.seat,o.at)}return n}function hl(t,e,n){let o=fl(t,e),r=c=>"peer"in c?t.characters.get(c.peer):t.pets.get(c.seat),s=(c,h)=>c===null?h===null?0:1:h===null?-1:Oe(h,c),a=(c,h)=>{let w="seat"in c?t.pets.get(c.seat)?.variant??0:-1,g="seat"in h?t.pets.get(h.seat)?.variant??0:-1;if(w!==g)return w-g;let k=q(c),m=q(h);return k<m?-1:k>m?1:0},i=c=>"seat"in c?o.get(c.seat)??null:null,u=n.filter(c=>i(c)!==null),f=n.filter(c=>i(c)===null);return u.sort((c,h)=>s(i(c),i(h))||a(c,h)),f.sort((c,h)=>s(r(c)?.lastPublish??null,r(h)?.lastPublish??null)||a(c,h)),[...u,...f]}var ur=4;function pl(t){let e=t.slice(1);return{chair:t[0]===void 0?null:qt(t[0]),visitors:e.slice(0,ur).map(qt),more:Math.max(0,e.length-ur)}}function ml(t,e){return e===0?{at:"chair",desk:t}:{at:"visitor",desk:t,tile:e-1}}var gl=t=>t.at==="chair"||t.at==="stool"?"sit":"idle";function bl(t,e){switch(t.at){case"home":return e.at==="home"&&t.spot===e.spot;case"behind":return e.at==="behind"&&t.peer===e.peer;case"visitor":return e.at==="visitor"&&t.desk===e.desk&&t.tile===e.tile;case"facing":return e.at==="facing"&&t.desk===e.desk&&dr(t.actor,e.actor);default:return e.at===t.at&&cl(e)===t.desk}}var _l=()=>({lastEvent:null,chair:null,visitors:[],more:0,claims:[]});function pr(t,e,n,o){let r=ll(t),s=new Map;for(let[c,h]of t.pets)h.live&&s.set(q({seat:c}),ul(t,r,c,h,n));for(let[c,h]of t.characters)s.set(q({peer:c}),dl(t,r,e,c,h,s,n));let a=new Map,i=(c,h,w)=>{let g=s.get(c);"desk"in g&&Dn(a,g.desk,w?{peer:h}:{seat:h})};for(let c of t.characters.keys())i(q({peer:c}),c,!0);for(let[c,h]of t.pets)h.live&&i(q({seat:c}),c,!1);let u=new Map;for(let[c,h]of s)"place"in h&&u.set(c,h.place);for(let[c,h]of a){let w=hl(t,c,h);w.forEach((k,m)=>u.set(q(k),ml(c,m)));let g=t.desks.get(c)??_l();Object.assign(g,pl(w)),t.desks.set(c,g)}for(let[c,h]of t.desks)a.has(c)||Object.assign(h,{chair:null,visitors:[],more:0}),h.lastEvent===null&&h.chair===null&&h.visitors.length===0&&h.claims.length===0&&t.desks.delete(c);let f=(c,h)=>{let w=u.get(c),g=!bl(h.place,w);h.place=w,(g||c===o)&&(h.pose=gl(w))};for(let[c,h]of t.characters)f(q({peer:c}),h);for(let[c,h]of t.pets)h.live&&f(q({seat:c}),h)}var br=64;var wl=256;function Al(t){return{at:{height:t.height,sub:t.sub,k:t.k},badge:"none",branchMovedAt:null,characters:new Map,pets:new Map,desks:new Map,claims:new Map,requests:new Map,boxes:new Map,bangs:new Map,beat:[]}}function wt(t){if(typeof t!="object"||t===null)return t;if(Array.isArray(t)){let n=new Array(t.length);for(let o=0;o<t.length;o++)n[o]=wt(t[o]);return n}if(t instanceof Map){let n=new Map;for(let[o,r]of t)n.set(o,wt(r));return n}if(t instanceof Set){let n=new Set;for(let o of t)n.add(wt(o));return n}let e={};for(let n of Object.keys(t))e[n]=wt(t[n]);return e}function Gt(t){return wt(t)}var at=t=>({height:t.height,sub:t.sub,k:t.k}),bt=t=>"peer"in t?{peer:t.peer}:{seat:t.seat};function _r(t,e){let n=t.desks.get(e);return n===void 0&&(n={lastEvent:null,chair:null,visitors:[],more:0,claims:[]},t.desks.set(e,n)),n}function ze(t,e,n){e!==null&&(_r(t,e).lastEvent=n)}function mr(t,e,n){let o=t.desks.get(n);o!==void 0&&(o.claims=o.claims.filter(r=>r!==e))}function yl(t,e,n){let o=_r(t,n.desk),r=a=>{let i=t.claims.get(a);return i!==void 0&&(i.order<n.order||i.order===n.order&&Oe(i.at,n.at)<0)},s=0;for(;s<o.claims.length&&r(o.claims[s]);)s++;o.claims.splice(s,0,e)}function gr(t,e){if("peer"in e)return t.characters.get(e.peer);let n=t.pets.get(e.seat);return n!==void 0&&n.live?n:void 0}function _t(t,e,n){let o=t.characters.get(e);o!==void 0&&n(o)}function wr(t,e,n){e.height!==t.at.height&&(t.beat=[]),t.beat.push(wt(e)),t.at=at(e);let o=null,r=null;switch(e.kind){case"room_open":case"person_bang":case"note":case"pose_relaxed":break;case"room_sign":t.branchMovedAt=e.height;break;case"room_badge":t.badge=e.level;break;case"person_enter":case"person_respawn":{let s=t.characters.get(e.peer);s===void 0?t.characters.set(e.peer,{place:{at:"home",spot:Pn(n,e.peer)},pose:"idle",lastPublish:null,lastDesk:null,lastClaimOp:null,ghost:!1,absent:!1,frozen:null,slowedUntil:null,rules:!1,credit:!1}):Object.assign(s,{absent:!1,ghost:!1,lastPublish:null,lastDesk:null,lastClaimOp:null}),r=q({peer:e.peer});break}case"person_exit":t.characters.delete(e.peer);break;case"person_absent":_t(t,e.peer,s=>{s.absent=!0});break;case"person_ghost":_t(t,e.peer,s=>{s.ghost=!0});break;case"person_unghost":_t(t,e.peer,s=>{s.ghost=!1});break;case"person_freeze":_t(t,e.peer,s=>{s.frozen=e.reasonCode});break;case"person_thaw":_t(t,e.peer,s=>{s.frozen=null});break;case"person_slowed":_t(t,e.peer,s=>{s.slowedUntil=e.until});break;case"person_badge":if("peer"in e.actor){let s=t.characters.get(e.actor.peer);s!==void 0&&e.badge==="rules"&&(s.rules=e.on),s!==void 0&&e.badge==="credit"&&(s.credit=e.on)}else if(e.badge==="health"){let s=t.pets.get(e.actor.seat);s!==void 0&&s.live&&(s.ssCode=e.on?e.code:null)}break;case"pet_spawn":{let s=t.pets.get(e.seat);if(s===void 0){let a=0;for(let i of t.pets.values())i.owner===e.owner&&a++;t.pets.set(e.seat,{place:{at:"behind",peer:e.owner},pose:"idle",lastPublish:null,lastDesk:null,lastClaimOp:null,owner:e.owner,variant:a,live:!0,ssCode:null}),r=q({seat:e.seat})}else s.live||(Object.assign(s,{owner:e.owner,live:!0,ssCode:null,lastPublish:null,lastDesk:null,lastClaimOp:null}),r=q({seat:e.seat}));break}case"pet_poof":{let s=t.pets.get(e.seat);s!==void 0&&s.live&&Object.assign(s,{live:!1,ssCode:null,place:{at:"behind",peer:s.owner},pose:"idle"});break}case"publish":{let s=gr(t,e.actor);s!==void 0&&(s.lastPublish=at(e),s.lastDesk=e.target,r=q(e.actor)),ze(t,e.target,e.height);for(let a of e.others)ze(t,a,e.height);break}case"conflict":e.source==="hold"&&e.holdId!==null&&t.bangs.set(e.holdId,{on:bt(e.on),desk:e.desk}),ze(t,e.desk,e.height);break;case"box":e.terminal?(t.boxes.delete(e.holdId),t.bangs.delete(e.holdId)):t.boxes.set(e.holdId,{owner:bt(e.owner),desk:e.desk,holdKind:e.holdKind,residence:e.residence,state:e.state,localOnly:e.localOnly}),ze(t,e.desk,e.height);break;case"claim_take":case"claim_move":{let s=t.claims.get(e.claimId);s!==void 0&&(mr(t,e.claimId,s.desk),ze(t,s.desk,e.height));let a={seat:e.seat,desk:e.desk,order:e.order,label:e.label===null?null:{simple:e.label.simple,qualname:e.label.qualname},granularity:e.granularity,lines:e.lines===null?null:[e.lines[0],e.lines[1]],stale:!1,reservedFor:s?.reservedFor??null,grantee:s===void 0||s.grantee===null?null:bt(s.grantee),otherRules:e.otherRules,at:at(e)};t.claims.set(e.claimId,a),yl(t,e.claimId,a),ze(t,e.desk,e.height);let i=t.pets.get(e.seat);i!==void 0&&i.live&&(i.lastClaimOp=at(e)),r=q({seat:e.seat});break}case"claim_stale":{let s=t.claims.get(e.claimId);s!==void 0&&(s.stale=!0,ze(t,s.desk,e.height));break}case"claim_release":{let s=t.claims.get(e.claimId);s!==void 0&&(t.claims.delete(e.claimId),mr(t,e.claimId,s.desk),ze(t,s.desk,e.height));break}case"claim_reserve":{let s=t.claims.get(e.claimId);s!==void 0&&(s.reservedFor=e.request,ze(t,s.desk,e.height));break}case"grant_start":case"grant_end":{let s=t.claims.get(e.claimId);s!==void 0&&(s.grantee=e.kind==="grant_start"?bt(e.grantee):null,ze(t,s.desk,e.height),e.kind==="grant_start"&&(o={actor:q(e.grantee),kind:"stool",desk:s.desk},r=o.actor));break}case"request_open":t.requests.set(e.request,{from:bt(e.from),holder:bt(e.holder),desk:e.desk,status:null}),ze(t,e.desk,e.height),o={actor:q(e.from),kind:"face",request:e.request},r=o.actor;break;case"request_status":{let s=t.requests.get(e.request);s!==void 0&&e.status==="returned"?t.requests.delete(e.request):s!==void 0&&(s.status=e.status);break}case"answer":e.verb!=="later"&&t.requests.delete(e.request);break;case"save":for(let s of e.desks)ze(t,s,e.height);break}if(pr(t,n,o,r),e.kind==="pose_relaxed"){let s=gr(t,e.actor);s!==void 0&&(s.pose="relaxed")}}var lt=class{s;layout;last;constructor(e,n){this.s=Gt(e),this.layout=n;let o=e.beat.at(-1);this.last=o===void 0?null:at(o)}push(e){if(this.last!==null&&Oe(e,this.last)<=0||Oe(e,this.s.at)<0)throw new RangeError(`SceneReducer.push: the event at ${e.height}.${e.sub}.${e.k} is not after ${this.s.at.height}.${this.s.at.sub}.${this.s.at.k}`);let n=Gt(this.s);wr(n,e,this.layout()),this.s=n,this.last=at(e)}scene(){return Gt(this.s)}peek(){return this.s}};function kl(t,e){let n=0,o=t.length;for(;n<o;){let r=n+o>>>1;t[r].height>e?o=r:n=r+1}return n}function Vn(t,e){let n=t.segments;if(n.length===0)return Al(e);let o=0;for(let a=0;a<n.length;a++)n[a].hs<e.height&&(o=a);let r=o+1<n.length?n[o+1].hs:1/0,s=Gt(n[o].start);for(let a=o===0?0:kl(t.events,n[o].hs);a<t.events.length;a++){let i=t.events[a];if(i.height>r||Oe(i,e)>0)break;wr(s,i,t.layout)}return Oe(e,s.at)>0&&(e.height!==s.at.height&&(s.beat=[]),s.at=at(e)),s}function Ar(t,e){let n=t.desks.get(e)?.lastEvent??null;return n!==null&&t.at.height-n>=wl}function yr(t,e){return t.slowedUntil!==null&&e.height<t.slowedUntil}function kr(t,e,n){return e==="left"?"PH_LEFT":e==="absent"?"PH_PRESUMED_ABSENT":t!==void 0&&t.frozen!==null?t.frozen==="PAUSED"?"PH_PAUSED":t.frozen==="NOHOOKS"?"PH_NOT_COORDINATED":"PH_FROZEN":t!==void 0&&yr(t,n)?"PH_SLOWED":t!==void 0&&t.ghost?null:"PH_OK"}function At(t,e){let n=Number.isSafeInteger(e)&&e>=0?t.desks[e]:void 0;if(n===void 0)return"?";switch(n.kind){case"big_table":return null;case"file":return n.path??Nn(n)??"?";case"folder":return Nn(n)??"?";case"shelf":return n.key}}function Mt(t,e,n){let o="peer"in e?t.characters.get(e.peer):t.pets.get(e.seat);if(o===void 0||"seat"in e&&!t.pets.get(e.seat).live)return null;let r=o.place;if(r.at!=="chair"&&r.at!=="stool")return null;let s=r.desk;if("seat"in e){let a=t.desks.get(s)?.claims??[],i=null;for(let u of t.claims.values())u.stale||u.seat!==e.seat||u.desk!==s||(i===null||Oe(u.at,i.at)>0)&&(i=u);if(i!==null){let u=i.label;return u===null?{code:"UI_VIZ_HOLDING",label:null}:{code:"UI_VIZ_HOLDING",label:a.some(c=>{let h=t.claims.get(c);return h!==void 0&&h!==i&&h.label!==null&&h.label.simple===u.simple})?u.qualname:u.simple}}}return o.lastPublish!==null&&o.lastDesk===s?{code:"UI_VIZ_LAST_SHARED_HERE",path:At(n,s),height:o.lastPublish.height}:null}var Il=Object.freeze(["UI_VIZ_DEMO_CAPTION_1","UI_VIZ_DEMO_CAPTION_2","UI_VIZ_DEMO_CAPTION_3","UI_VIZ_DEMO_CAPTION_4","UI_VIZ_DEMO_CAPTION_5"]),Ir=["PH_OK","PH_OFFLINE","PH_PAUSED","PH_FROZEN","PH_NOT_COORDINATED","PH_PRESUMED_ABSENT","PH_LEFT","PH_SLOWED"],Sr=["SS_FULL","SS_HOOK_ONLY","SS_NO_MCP","SS_NO_HOOKS","SS_DEGRADED","SS_PAUSED","SS_PULL_MODE"],Sl=Object.freeze({cli:Object.freeze(["UI_VIZ_OPENED","UI_VIZ_URL","UI_VIZ_OPEN_FAILED","UI_VIZ_TERMINAL_ONLY","RF_VIZ_START_FAILED","RF_VIZ_BIND_FAILED","RF_VIZ_NO_ROOMS","RF_VIZ_REPO_NOT_LIVE","RF_VIZ_DEMO_INVALID"]),page:Object.freeze(["UI_VIZ_STOPPED","UI_VIZ_LINK_EXPIRED","UI_VIZ_LINK_REUSED","UI_VIZ_NEED_LINK","UI_VIZ_BAD_HOST","UI_VIZ_NOT_FOUND","UI_VIZ_NO_ROOMS","UI_VIZ_ROOM_AMBIGUOUS","UI_VIZ_ROOM_DOWN","UI_VIZ_ROOM_GONE","UI_VIZ_NO_BOARD","UI_VIZ_RECONNECTING","UI_VIZ_VERSION_SKEW","UI_VIZ_NEWER_PROTOCOL","UI_VIZ_CHECKPOINT_MISMATCH","UI_VIZ_INCIDENT_FROZEN","UI_VIZ_STATUS_UNREADABLE","UI_VIZ_LAST_FETCH","UI_VIZ_BOARD_FULL","UI_VIZ_BOARD_NEAR_FULL","UI_VIZ_DEMO_BANNER",...Il,"UI_VIZ_CAUGHT_UP","UI_VIZ_NEW_PILL","UI_VIZ_MORE","UI_VIZ_SEEN_AGO","UI_VIZ_SEEN_BEFORE_OPEN"]),scene:Object.freeze(["UI_VIZ_YOU","UI_VIZ_LAST_SHARED_HERE","UI_VIZ_HOLDING","UI_VIZ_SHELF_DESK","UI_VIZ_BIG_TABLE","UI_VIZ_GRANT_PAUSE","UI_VIZ_HOST_REFUSED","UI_VIZ_LABEL_UNVERIFIED","UI_VIZ_SCENE_SUMMARY","UI_VIZ_SIGN_BASE_MOVE","UI_VIZ_TAG_RESERVED","UI_VIZ_TAG_LINES","UI_VIZ_TAG_CHECKS","UI_VIZ_CHIP_ASKED_AGAIN","UI_VIZ_BUBBLE_GO_FIRST","UI_VIZ_BADGE_VERSION","UI_VIZ_BADGE_RULES","UI_VIZ_BADGE_CREDIT","UI_VIZ_BADGE_HEALTH","UI_VIZ_FOLLOWING","UI_VIZ_NOW_ASKS","UI_VIZ_NOW_ASKED_BY","UI_VIZ_NOW_LAST_SHARED","UI_VIZ_NOW_LAST_SHARED_TABLE","UI_VIZ_NOW_NOTHING","UI_VIZ_NOW_NOT_HERE","UI_VIZ_FOLLOW_ENDED"]),icon:Object.freeze(["UI_VIZ_ICON_QUEUED","UI_VIZ_ICON_ASKED","UI_VIZ_ICON_AWAITING_HUMAN","UI_VIZ_ICON_UNDELIVERABLE","UI_VIZ_ICON_ACCEPTED","UI_VIZ_ICON_DECLINED","UI_VIZ_ICON_LATER","UI_VIZ_ICON_DAEMON","UI_VIZ_ICON_WAKE"]),card:Object.freeze(["UI_VIZ_CARD_ROOM_OPEN","UI_VIZ_CARD_JOIN","UI_VIZ_CARD_REJOIN","UI_VIZ_CARD_LEAVE","UI_VIZ_CARD_SEAT_START","UI_VIZ_CARD_SEAT_END","UI_VIZ_CARD_REQUEST","UI_VIZ_CARD_ANSWER","UI_VIZ_CARD_NOTE","UI_VIZ_CARD_K4","UI_VIZ_CARD_CONFLICT","UI_VIZ_CARD_BREACH","UI_VIZ_CARD_ABSENT","UI_VIZ_CARD_SAVE","UI_VIZ_CARD_FREEZE","UI_VIZ_CARD_THAW","UI_VIZ_CARD_SLOWED","UI_VIZ_CARD_NONRETRYABLE","UI_VIZ_CARD_BASE_MOVE","UI_VIZ_CARD_BOARD_FULL","UI_VIZ_CARD_VERSION","UI_VIZ_CARD_RULES","UI_VIZ_CARD_HEALTH","UI_VIZ_CARD_PUBLISH"]),recording:Object.freeze(["UI_VIZ_RECORD_NOTICE","UI_VIZ_RECORD_UNSUPPORTED","UI_VIZ_RECORD_CAP","UI_VIZ_RECORD_SIZE","UI_VIZ_RECORD_INTERRUPTED","UI_VIZ_ANON_ROOM","UI_VIZ_ANON_NAME_APRICOT","UI_VIZ_ANON_NAME_AMBER","UI_VIZ_ANON_NAME_SKY","UI_VIZ_ANON_NAME_GREEN","UI_VIZ_ANON_NAME_LEMON","UI_VIZ_ANON_NAME_BLUE","UI_VIZ_ANON_NAME_PINK","UI_VIZ_ACC_BEANIE","UI_VIZ_ACC_HEADPHONES","UI_VIZ_ACC_SUNGLASSES","UI_VIZ_ACC_SCARF","UI_VIZ_ACC_SPROUT","UI_VIZ_ACC_CAP","UI_VIZ_ACC_BOW","UI_VIZ_ACC_GLASSES"]),control:Object.freeze(["UI_VIZ_CTRL_PLAY","UI_VIZ_CTRL_PAUSE","UI_VIZ_CTRL_LIVE","UI_VIZ_CTRL_SPEED","UI_VIZ_CTRL_LOAD_EARLIER","UI_VIZ_CTRL_RECORD","UI_VIZ_CTRL_REDUCED_MOTION","UI_VIZ_CTRL_LANGUAGE","UI_VIZ_CTRL_ZOOM","UI_VIZ_CTRL_COARSE","UI_VIZ_CTRL_ANONYMIZE","UI_VIZ_FILTER_ALL","UI_VIZ_FILTER_PERSON","UI_VIZ_FILTER_FILE","UI_VIZ_FILTER_CONVERSATION","UI_VIZ_FILTER_ACTIVITY","UI_VIZ_FILTER_CONFLICTS","UI_VIZ_FILTER_SYSTEM","UI_VIZ_CTRL_FOLLOW","UI_VIZ_CTRL_POSITION"]),log:Object.freeze(["SEC_VIZ_BAD_HOST","SEC_VIZ_BAD_ORIGIN","SEC_VIZ_BAD_TOKEN","SEC_VIZ_LAUNCH_REUSED","SEC_VIZ_LAUNCH_EXPIRED","SEC_VIZ_METHOD","SEC_VIZ_LIMIT","VIZ_EXIT_IDLE","VIZ_EXIT_LIFETIME","VIZ_EXIT_LAUNCH_UNUSED","VIZ_EXIT_LAUNCH_REUSED","VIZ_EXIT_PLUGIN_REMOVED","VIZ_EXIT_SIGNAL","VIZ_LOG_DROPPED"]),reused:Object.freeze([...Ir,...Sr,"UI_DUR_S","UI_DUR_MIN","UI_DUR_H","UI_INTERNAL_ERROR","SEC_SECRET_REDACTED","SEC_RECORD_INVALID","SEC_REFUSE_RUNTIME_INTEGRITY","RF_UNKNOWN_FLAG","START_TOOL_VERSION"])}),El=new Set(Object.values(Sl).flat()),Rl=Object.freeze(["UI_VIZ_","PH_","SS_","UI_DUR_"]),vl=new Set(["EPOCH","MASS","PAUSED","INCIDENT","CONFIG","NOHOOKS"]),Ol=new Set(["HOST_THROTTLED","BOARD_FULL"]),Ml=new Set(["OFFLINE","AUTH","NONRETRYABLE","VERSION"]);var Er=new Set(Ir),Rr=new Set(Sr);var Un=new Set([...vl,...Ol,...Ml]),cu=new Set([...[...El].filter(t=>Rl.some(e=>t.startsWith(e))),...Un,"UI_INTERNAL_ERROR"]);var Se=(t,e,n,o)=>Object.freeze({frames:t,frameMs:e,durationMs:n,reduced:o}),du=Object.freeze({idle:Se(2,600,null,"off"),walk:Se(4,100,null,"crossfade"),sit:Se(2,140,null,"icon"),sparkle_small:Se(4,100,400,"icon"),sparkle_big:Se(6,100,600,"icon"),planes:Se(6,100,600,"icon"),exclaim:Se(2,350,700,"static"),think:Se(3,350,null,"static"),bubble:Se(1,200,null,"static"),zzz:Se(3,600,null,"static"),relaxed:Se(2,900,null,"static"),ghost:Se(1,0,null,"same"),frozen:Se(1,0,null,"same"),slowed:Se(1,0,null,"same"),enter:Se(4,100,400,"crossfade"),exit:Se(4,100,400,"crossfade"),spawn:Se(3,100,300,"crossfade"),poof:Se(3,100,300,"crossfade"),celebrate:Se(3,400,1200,"icon"),parcel:Se(1,0,null,"icon")});var $t=300,Cl=800,xl=5e3,vr=4,Or=3e3,Wt=Object.freeze([.5,1,2,4,8]);function Mr(t){return t.kind==="conflict"&&t.source==="hold"&&t.holdId!==null}function Xt(t){return Cl/t}function Cr(t){return t*$t>xl}var Zn=1e4;function Tr(t){let e=0;for(let o of t.pets.values())o.live&&e++;let n=t.beat.filter(o=>o.kind==="conflict"&&!Mr(o)).length;return{people:t.characters.size,sessions:e,open:t.requests.size,conflicts:t.bangs.size+n}}var Yt=class{constructor(e){this.minGapMs=e}last=null;held=null;offer(e,n){return this.ready(n)?this.announce(e,n):(this.held=e,null)}flush(e){return this.held!==null&&this.ready(e)?this.announce(this.held,e):null}ready(e){return this.last===null||e-this.last>=this.minGapMs}announce(e,n){return this.last=n,this.held=null,e}},Jt=class{#e=null;reduced(e){return this.#e??e}toggle(e){this.#e=!this.reduced(e)}},xr=Object.freeze(Object.assign(Object.create(null),{L:"live",l:"live",Escape:"clear_filters","+":"zoom_in","-":"zoom_out",ArrowLeft:"step_back",ArrowRight:"step_fwd",PageUp:"page_back",PageDown:"page_fwd",Enter:"select",F:"follow",f:"follow"}));function Qt(t){return t.metaKey||!t.getModifierState("AltGraph")&&(t.ctrlKey||t.altKey)}function en(t,e,n){if(n)return null;let o=Object.hasOwn(xr,t)?xr[t]:null;return o===null||e&&o!=="clear_filters"?null:o}var Lr=64;function tn(t,e){switch(t){case"step_back":return-1;case"page_back":return-Lr;case"step_fwd":return e?null:1;case"page_fwd":return e?null:Lr;default:return null}}function Nr(t){return t!=="live"&&t!=="booting"}function Dr(t){let e=t.live&&!t.stale;return{on:e,off:t.stale,pressed:e}}function Fn(t){return t===null?null:t.down?"UI_VIZ_ROOM_DOWN":t.unreadable?"UI_VIZ_STATUS_UNREADABLE":null}var Ll=t=>t!==null&&Er.has(t)&&t!=="PH_OFFLINE"?t:null,Tl=t=>t!==null&&Rr.has(t)?t:null;function Pr(t,e,n){let o=[],r=new Map,s=new Set;for(let a of e)r.has(a.handle)||r.set(a.handle,a.name),!(!t.characters.has(a.handle)||s.has(a.handle))&&(s.add(a.handle),o.push({handle:a.handle,person:a.handle,name:a.name,ph:Ll(a.ph),place:Mt(t,{peer:a.handle},n)}));for(let[a,i]of t.pets)i.live&&o.push({handle:a,person:i.owner,name:r.get(i.owner)??i.owner,ph:Tl(i.ssCode),place:Mt(t,{seat:a},n)});return o}var Nl="\\0",Vr="\\uFEFF";function Ur(t){let e="",n=!1,o=!0,r=!1,s=[],a="",i=null,u=()=>{s.length>0&&t({id:i,event:a===""?"message":a,data:s.join(`\n`)}),s=[],a="",i=null},f=c=>{if(c==="")return u();if(c.startsWith(":"))return;let h=c.indexOf(":"),w=h<0?c:c.slice(0,h),g=h<0?"":c.slice(h+1);g.startsWith(" ")&&(g=g.slice(1)),w==="data"?s.push(g):w==="event"?a=g:w==="id"&&!g.includes(Nl)&&(i=g)};return{push(c){if(r||c==="")return;let h=c;o&&(o=!1,h.startsWith(Vr)&&(h=h.slice(Vr.length))),n&&h.startsWith(`\n`)&&(h=h.slice(1)),n=!1,e+=h;let w=0;for(let g=0;g<e.length;g++){let k=e[g];k!==`\n`&&k!=="\\r"||(f(e.slice(w,g)),k==="\\r"&&(g+1===e.length?n=!0:e[g+1]===`\n`&&g++),w=g+1)}e=e.slice(w)},end(){r=!0,e="",s=[]}}}var Zr=1e3,Bn=3e4,Dl=3e4,Fr=/^[0-9a-f]{64}$/,Pl=/^(0|[1-9][0-9]{0,15})$/,Vl=new Set(["timeline","room_snapshot","layout","overlay","room","reset","bye"]),Ul=new Set(["reset","bye"]),it=t=>typeof t=="object"&&t!==null&&!Array.isArray(t),nn=t=>typeof t=="number"&&Number.isSafeInteger(t)&&t>=0,Zl=t=>it(t)&&typeof t.code=="string"?t.code:null;function Fl(t){return!it(t)||!nn(t.cursor)||!Array.isArray(t.rooms)?!1:t.rooms.every(e=>it(e)&&typeof e.room_id=="string"&&it(e.layout)&&nn(e.layout.version))}function Bl(t){return!it(t)||typeof t.type!="string"||!Vl.has(t.type)?!1:Ul.has(t.type)?!0:typeof t.room_id!="string"?!1:t.type==="layout"?it(t.layout)&&nn(t.layout.version)&&nn(t.layout.from_version):t.type==="room"?typeof t.change=="string":!0}function zn(t){try{t()}catch(e){queueMicrotask(()=>{throw e})}}var on=class{constructor(e,n){this.io=e;this.on=n}state="booting";started=!1;session=null;lastId=0;versions=new Map;gen=0;stream=null;attempt="fresh";cancelTimer=null;cancelStable=null;reloading=!1;reloadMs=0;async start(e){if(!this.started){if(this.started=!0,e!==null){let n=++this.gen,o=null;try{o=await this.io.request({r:"session"},{method:"POST",headers:{"X-Cowork-Launch":e}})}catch{o=null}if(n!==this.gen||this.terminal())return;if(o===null)return this.finish("stopped");if(o.status===401){let s=Zl(o.json);return this.finish(s==="UI_VIZ_LINK_REUSED"?"link_reused":s==="UI_VIZ_LINK_EXPIRED"?"link_expired":"need_link")}if(o.status!==200)return this.finish("stopped");let r=it(o.json)?o.json.session:void 0;if(typeof r!="string"||!Fr.test(r))return this.finish("need_link");this.session=r,this.io.storage.set({session:r})}else{let n=this.io.storage.get().session;if(n===null||!Fr.test(n))return this.finish("need_link");this.session=n}await this.loadWorld(!1)}}stop(){this.finish("stopped")}terminal(){return this.state==="stopped"||this.state==="link_reused"||this.state==="link_expired"||this.state==="need_link"}setState(e){e!==this.state&&(this.state=e,zn(()=>this.on.state(e)))}finish(e){this.terminal()||(this.abandonStream(),this.clearTimer(),(e==="stopped"||e==="link_reused")&&this.io.storage.clear(),this.setState(e))}abandonStream(){this.gen++,this.clearStable();let e=this.stream;this.stream=null,e?.cancel()}clearTimer(){let e=this.cancelTimer;this.cancelTimer=null,e?.()}clearStable(){let e=this.cancelStable;this.cancelStable=null,e?.()}worked(){this.attempt="fresh",this.clearStable()}settled(){this.reloading=!1,this.reloadMs=0}schedule(e,n){this.clearTimer(),this.cancelTimer=this.io.timer(e,()=>{this.cancelTimer=null,n()})}async loadWorld(e){let n=++this.gen,o=null;try{o=await this.io.request({r:"world"},{method:"GET",headers:{"X-Cowork-Session":this.session}})}catch{o=null}if(n!==this.gen||this.terminal())return;if(o===null||o.status!==200||!Fl(o.json))return this.finish(o?.status===401?"need_link":"stopped");let r=o.json;this.versions=new Map(r.rooms.map(a=>[a.room_id,a.layout.version])),this.lastId=r.cursor,zn(()=>this.on.world(r));let s=e?"last":"fresh";await this.openStream(s)==="failed"&&this.failed(s)}async openStream(e){let n=++this.gen,o=null;try{o=await this.io.stream({"X-Cowork-Session":this.session,"Last-Event-ID":String(this.lastId)})}catch{o=null}return n!==this.gen||this.terminal()?(o?.cancel(),"gone"):o===null||o.status!==200?(o?.cancel(),"failed"):(this.stream=o,this.attempt=e,this.cancelStable=this.io.timer(Dl,()=>{this.cancelStable=null,n===this.gen&&(this.worked(),this.settled())}),this.setState("live"),this.pump(n,o),"live")}async pump(e,n){let o=Ur(r=>{e===this.gen&&this.dispatch(r)});for(;;){let r;try{r=await n.read()}catch{r=null}if(e!==this.gen)return;if(r===null)break;if(o.push(r),e!==this.gen)return}o.end(),this.broken()}dispatch(e){let n=e.id!==null&&Pl.test(e.id)?Number(e.id):null,o;try{o=JSON.parse(e.data)}catch{o=void 0}if(n===null||!Number.isSafeInteger(n)||!Bl(o)||o.type!==e.event)return this.broken();switch(this.worked(),o.type){case"bye":return this.finish("stopped");case"reset":return this.reload();case"room":if(o.change==="added")return this.reload();break;case"layout":{let r=this.versions.get(o.room_id);if(r===void 0)return this.reload();if(o.layout.version>r){if(o.layout.from_version!==r)return this.reload();this.versions.set(o.room_id,o.layout.version)}break}default:break}this.lastId=n,this.settled(),zn(()=>this.on.payload(o,n))}reload(){if(this.abandonStream(),!this.reloading){this.reloading=!0,this.loadWorld(!1);return}this.reloadMs=this.reloadMs===0?Zr:Math.min(this.reloadMs*2,Bn),this.setState("reconnecting"),this.schedule(this.reloadMs,()=>void this.loadWorld(!1))}broken(){if(this.terminal())return;let e=this.attempt;this.abandonStream(),this.failed(e)}failed(e){if(this.terminal())return;if(e==="last")return this.finish("stopped");if(this.setState("reconnecting"),e!=="fresh"&&e>=Bn)return void this.loadWorld(!0);let n=e==="fresh"?Zr:Math.min(e*2,Bn);this.schedule(n,()=>void this.retry(n))}async retry(e){await this.openStream(e)==="failed"&&this.failed(e)}};function Br(t,e){return e!==null&&t.rooms.some(n=>n.room_id===e)?e:t.rooms[0]?.room_id??null}var zl=300,zr=3,Hl=4,jl=new Set(["seek","snapshot","earlier","room"]),Hr=1,Kl=new Set(["start","chip","room"]),ql=new Set(["start","chip","seek","earlier","room"]);function Gl(t,e){let n=[];for(let[o,r]of t.pets)r.live&&r.owner===e&&n.push(o);return n.sort((o,r)=>o<r?-1:o>r?1:0)}function jn(t,e){let n=t.characters.has(e)?[{peer:e}]:[];for(let o of Gl(t,e))n.push({seat:o});return n}function jr(t,e){if("peer"in e)return t.characters.get(e.peer)?.place;let n=t.pets.get(e.seat);return n!==void 0&&n.live?n.place:void 0}var $l=(t,e)=>"peer"in t?"peer"in e&&t.peer===e.peer:"seat"in e&&t.seat===e.seat;function Wl(t,e){switch(t.at){case"home":return e.at==="home"&&t.spot===e.spot;case"behind":return e.at==="behind"&&t.peer===e.peer;case"visitor":return e.at==="visitor"&&t.desk===e.desk&&t.tile===e.tile;case"facing":return e.at==="facing"&&t.desk===e.desk&&$l(t.actor,e.actor);default:return e.at===t.at&&(e.at==="chair"||e.at==="stool"||e.at==="beside")&&t.desk===e.desk}}function Wr(t,e,n){return jn(e,n).filter(o=>{let r=jr(t,o);return r===void 0||!Wl(r,jr(e,o))})}function Xl(t,e,n){let o=jn(e,n);if(o.length===0)return null;if(t!==null){let r=Wr(t,e,n);if(r.length>0)return r[0]}return o[0]}function Yl(t,e){if(t.length===0)return null;let n=Number.POSITIVE_INFINITY,o=Number.NEGATIVE_INFINITY;for(let r of t)n=Math.min(n,r.y),o=Math.max(o,r.y);return{start:Math.max(0,n-Hr),end:Math.min(e,o+1+Hr)}}function Kr(t,e,n,o,r){let s=Yl(t,o);if(s===null)return null;let{start:a,end:i}=s;if(!r&&a>=n.top&&i<=n.top+n.h)return null;let u=c=>Math.min(Math.max(0,o-n.h),Math.max(0,c));if(i-a<=n.h)return u((a+i)/2-n.h/2);let f=e??t[0];return u(f.y+.5-n.h/2)}var rn=class{#e=!1;#t=null;userScrolled(){this.#e=!0}due(e,n,o){return e!==null&&this.#e&&Wr(e,n,o).length===0?!1:(this.#e=!1,!0)}reset(){this.#t=null}step(e){if(e.peer===null||e.s===null)return this.#t=e.s,null;if(e.paused&&!ql.has(e.cause))return null;let n=e.s,o=e.peer,r=Kl.has(e.cause)?null:this.#t;if(this.#t=n,!this.due(r,n,o))return null;let s=jn(n,o).map(m=>e.tileOf(m)),a=Xl(r,n,o),i=a===null?null:e.tileOf(a),u=_*e.zoom.z/e.dpr,f=e.cause==="chip",c=Kr(s,i,{top:e.view.top/u,h:e.view.h/u},e.office.h,f),h=m=>({x:m.y,y:m.x}),g=e.office.w*u>e.view.w?Kr(s.map(h),i===null?null:h(i),{top:e.view.left/u,h:e.view.w/u},e.office.w,f):null;if(c===null&&g===null)return null;let k=e.paused?"jump":Jl({reducedMotion:e.reduced,speed:e.speed,cause:e.cause});return{top:c===null?e.view.top:c*u,left:g===null?e.view.left:g*u,motion:k,ms:k==="pan"?zl:0}}};function Xr(t,e){if(t!==null)return{by:"camera"};for(let n of e)if(n.kind==="publish")return{by:"rule",desk:n.target};return null}function Jl(t){return t.reducedMotion||t.speed>=Hl||jl.has(t.cause)?"jump":"pan"}function qr(t,e){return"peer"in e?e.peer:t.pets.get(e.seat)?.owner??e.seat}function Gr(t,e,n){return"peer"in e?e.peer===n:t.pets.get(e.seat)?.owner===n}var $r=(t,e)=>t<e?-1:t>e?1:0;function Hn(t){return{shown:t.slice(0,zr),more:Math.max(0,t.length-zr)}}function Yr(t,e,n){let o=[...t.claims].filter(([,c])=>!c.stale&&t.pets.get(c.seat)?.owner===n).sort(([c,h],[w,g])=>h.desk-g.desk||h.order-g.order||Oe(h.at,g.at)||$r(c,w)),r=Hn(o.map(([c,h])=>{let w=h.label,g=w!==null&&[...t.claims].some(([k,m])=>k!==c&&m.desk===h.desk&&m.label!==null&&m.label.simple===w.simple);return{path:At(e,h.desk)??"?",label:w===null?null:g?w.qualname:w.simple}})),s=[...t.requests].sort(([c],[h])=>$r(c,h)),a=Hn(s.filter(([,c])=>Gr(t,c.from,n)).map(([c,h])=>({target:qr(t,h.holder),id:c}))),i=Hn(s.filter(([,c])=>Gr(t,c.holder,n)).map(([c,h])=>({target:qr(t,h.from),id:c}))),u=[t.characters.get(n),...[...t.pets.values()].filter(c=>c.owner===n)],f=null;for(let c of u)c===void 0||c.lastPublish===null||c.lastDesk===null||(f===null||Oe(c.lastPublish,f.at)>0)&&(f={at:c.lastPublish,desk:c.lastDesk});return{peer:n,here:t.characters.has(n),holding:r.shown,asks:a.shown,askedBy:i.shown,lastShared:f===null?null:{path:At(e,f.desk),height:f.at.height},more:{holding:r.more,asks:a.more,askedBy:i.more}}}var Ql=new Map([["asked","UI_VIZ_ICON_ASKED"],["queued_until_turn_end","UI_VIZ_ICON_QUEUED"],["awaiting_human","UI_VIZ_ICON_AWAITING_HUMAN"],["undeliverable","UI_VIZ_ICON_UNDELIVERABLE"]]);function Jr(t,e,n){let o=(h,w,g,k=null,m=null)=>({row:h,code:w,params:g,label:k,link:m}),r=n(t.peer),s=e.characters.get(t.peer),a=o("header","UI_VIZ_FOLLOWING",{name:r},s===void 0?null:kr(s,s.absent?"absent":"active",e.at));if(!t.here)return[a,o("not_here","UI_VIZ_NOW_NOT_HERE",{name:r})];let i=[a],u=h=>{h>0&&i.push(o("more","UI_VIZ_MORE",{n:h}))};for(let h of t.holding)i.push(o("holding","UI_VIZ_HOLDING",{label:h.label??"?"},"UI_VIZ_LABEL_UNVERIFIED",h.path));u(t.more.holding);let f=(h,w,g)=>o(h,w,{target:n(g.target),id:g.id},Ql.get(e.requests.get(g.id)?.status??"")??null,g.id);for(let h of t.asks)i.push(f("asks","UI_VIZ_NOW_ASKS",h));u(t.more.asks);for(let h of t.askedBy)i.push(f("asked_by","UI_VIZ_NOW_ASKED_BY",h));u(t.more.askedBy);let c=t.lastShared;return c!==null&&i.push(c.path===null?o("last_shared","UI_VIZ_NOW_LAST_SHARED_TABLE",{height:c.height}):o("last_shared","UI_VIZ_NOW_LAST_SHARED",{path:c.path,height:c.height})),i.length===1&&i.push(o("nothing","UI_VIZ_NOW_NOTHING",{})),i}var sn=class{#e=new Map;#t;constructor(e=()=>{}){this.#t=e}get(e){return this.#e.get(e)??null}toggle(e,n){return this.#e.has(e)?this.#n(e):n!==null&&(this.#e.set(e,n),this.#t(e,{code:"UI_VIZ_FOLLOWING",peer:n})),this.get(e)}filterChanged(e,n){this.#e.has(e)&&this.#e.get(e)!==n&&this.#n(e)}worldReloaded(e,n){let o=this.#e.get(e);o!==void 0&&!n.has(o)&&this.#n(e)}#n(e){let n=this.#e.get(e);n!==void 0&&(this.#e.delete(e),this.#t(e,{code:"UI_VIZ_FOLLOW_ENDED",peer:n}))}};var ei=/^#k=([0-9a-f]{64})$/;function ti(t){let e=ei.exec(t);return e===null?null:e[1]}function Qr(t){let e=t.hash;return e.startsWith("#k=")?(t.clear(),ti(e)):null}var es=Object.freeze(Object.assign(Object.create(null),{UI_VIZ_CARD_REQUEST:"conversation",UI_VIZ_CARD_ANSWER:"conversation",UI_VIZ_CARD_NOTE:"conversation",UI_VIZ_CARD_JOIN:"conversation",UI_VIZ_CARD_REJOIN:"conversation",UI_VIZ_CARD_LEAVE:"conversation",UI_VIZ_CARD_SEAT_START:"conversation",UI_VIZ_CARD_SEAT_END:"conversation",UI_VIZ_CARD_ABSENT:"conversation",UI_VIZ_CARD_K4:"conflict",UI_VIZ_CARD_CONFLICT:"conflict",UI_VIZ_CARD_BREACH:"conflict",UI_VIZ_CARD_PUBLISH:"activity",UI_VIZ_CARD_ROOM_OPEN:"system",UI_VIZ_CARD_VERSION:"system",UI_VIZ_CARD_RULES:"system",UI_VIZ_CARD_HEALTH:"system",UI_VIZ_CARD_FREEZE:"system",UI_VIZ_CARD_THAW:"system",UI_VIZ_CARD_SLOWED:"system",UI_VIZ_CARD_NONRETRYABLE:"system",UI_VIZ_CARD_SAVE:"system",UI_VIZ_CARD_BASE_MOVE:"system",UI_VIZ_CARD_BOARD_FULL:"system"}));var an=2e3,ni=5,oi="UI_VIZ_CARD_PUBLISH",ts="UI_VIZ_CARD_REQUEST",ri="UI_VIZ_CARD_ANSWER",si=6e4,Kn=(t,e)=>t[0]-e[0]||t[1]-e[1]||t[2]-e[2],ai=(t,e)=>t!==null&&e!==null&&("peer"in t?"peer"in e&&t.peer===e.peer:"seat"in e&&t.seat===e.seat),ns=(t,e)=>t!==null&&"peer"in t&&t.peer===e,ln=class{cards=[];byId=new Map;statuses=new Map;add(e,n){let o=!1;for(let r of e){if(this.byId.has(r.id))continue;let s={card:r,receivedAt:n};this.byId.set(r.id,s),this.cards.push(s),o=!0}if(o&&(this.cards.sort((r,s)=>Kn(r.card.at,s.card.at)),this.cards.length>an)){for(let r of this.cards.slice(0,this.cards.length-an))this.byId.delete(r.card.id);this.cards=this.cards.slice(this.cards.length-an)}}status(e){if(e.kind!=="request_status")return;let n=this.statuses.get(e.request);if(!(n!==void 0&&Kn(e.at,n.at)<0)&&(this.statuses.set(e.request,{at:[e.at[0],e.at[1],e.at[2]],status:e.status}),this.statuses.size>an)){let o=null;for(let[r,s]of this.statuses)(o===null||Kn(s.at,o[1])<0)&&(o=[r,s.at]);this.statuses.delete(o[0])}}rows(e){let n=[],o=new Map;for(let{card:r}of this.cards){if(!li(r,e))continue;if(r.code===ri&&r.parent!==null){let i=o.get(r.parent);if(i!==void 0){i.answers.push(r);continue}}if(r.code===oi&&r.actor!==null){let i=n[n.length-1];i!==void 0&&i.kind==="merged"&&ai(i.actor,r.actor)?i.cards.push(r):n.push({kind:"merged",actor:r.actor,cards:[r],chips:[],more:0});continue}let s=r.code===ts&&r.displayId!==null?this.statuses.get(r.displayId):void 0,a={kind:"card",card:r,answers:[],chips:s===void 0?[]:[s.status]};r.code===ts&&r.displayId!==null&&!o.has(r.displayId)&&o.set(r.displayId,a),n.push(a)}for(let r of n){if(r.kind!=="merged")continue;let s=new Set,a=0;for(let i of r.cards){for(let u of i.paths)s.add(u);a+=Math.max(0,i.n-i.paths.length)}r.chips=[...s].slice(0,ni),r.more=s.size+a-r.chips.length}return n}at(e){let n=0,o=this.cards.length;for(;n<o;){let s=n+o>>>1;this.cards[s].card.at[0]<e?n=s+1:o=s}let r=[];for(let s=n;s<this.cards.length&&this.cards[s].card.at[0]===e;s++)r.push(this.cards[s].card);return r}key(e,n,o){let r=s=>{let a=this.seenLabel(s,n,o);return a.kind==="seen_ago"?`${s.id}~${a.n}`:`${s.id}~${a.kind}`};return JSON.stringify(e.map(s=>s.kind==="card"?[r(s.card),s.chips,s.answers.map(r)]:[s.cards.map(r),s.chips,s.more]))}seenLabel(e,n,o){let r=e.at[0];if(o)return{kind:"height",height:r};let s=this.byId.get(e.id),a=s===void 0?e.seen_ms:s.card.seen_ms;if(a===null)return{kind:"before_open",height:r};let i=s===void 0?0:n-s.receivedAt;return{kind:"seen_ago",n:Math.max(0,Math.floor((a+i)/si))}}};function li(t,e){return(t.group==="system"?!e.system:!e.groups.has(t.group))||e.peer!==null&&!ns(t.actor,e.peer)&&!ns(t.target,e.peer)?!1:e.desk===null||t.desks.includes(e.desk)}function cn(t,e,n=()=>null){if(es[t.code]===void 0)return{code:"UI_INTERNAL_ERROR",params:{},quoted:null};let o={n:t.n};t.actor!==null&&(o.name=e(t.actor)),t.target!==null&&(o.target=e(t.target));let r=t.paths.length>0?t.paths[0]:t.desks.length>0?n(t.desks[0]):null;r!==null&&(o.path=r);let s=t.displayId??t.parent;return s!==null&&(o.id=s),{code:t.code,params:o,quoted:t.text}}function os(t,e,n,o){let r=o.down||o.noBoard||o.gone,s=new Map;n.forEach((u,f)=>{s.has(u)||s.set(u,f)});let a=[...t.characters.entries()].map(([u,f],c)=>({actor:u,c:f,i:c,r:s.get(u)??Number.POSITIVE_INFINITY}));a.sort((u,f)=>Number(u.c.ghost)-Number(f.c.ghost)||u.r-f.r||u.i-f.i);let i=a.slice(0,16).map(({actor:u,c:f})=>({actor:u,hue:r||f.ghost?null:e.get(u)?.hue??null,hollow:f.absent}));return{grey:r,dots:i}}function Ct(t){return t===null?null:{state:t.state,unreadable:t.unreadable,down:t.down}}function rs(t,e){return t===null||e?null:{you:t.you,parcels:t.holds,cart:t.incoming,boxes:t.ready}}var qn=64,ss=Number.MAX_SAFE_INTEGER;function xt(t,e){let n=0,o=t.length;for(;n<o;){let r=n+o>>>1;t[r].height>e?o=r:n=r+1}return n}var Lt=class{constructor(e){this.view=e}cache=new Map;sceneAt(e){let n=this.view(),o=n.segments;if(o.length===0)return Vn(n,e);let r=0;for(let c=0;c<o.length;c++)o[c].hs<e.height&&(r=c);let s=o[r],a=r+1<o.length?o[r+1].hs:Number.POSITIVE_INFINITY,i=n.events.length===0?Number.NEGATIVE_INFINITY:n.events[n.events.length-1].height,u=s.hs+qn*Math.floor((Math.min(e.height,i)-1-s.hs)/qn);if(!(u>s.hs))return this.reduceFrom(n,s.start,r===0?0:xt(n.events,s.hs),a,e);let f=this.entry(n,r,u);return this.reduceFrom(n,f,xt(n.events,u),a,e)}holds(e){let n=this.view();if(n.segments.length===0)return!1;let o=Math.max(n.segments[n.segments.length-1].hs,n.events.length===0?Number.NEGATIVE_INFINITY:n.events[n.events.length-1].height);return e>=n.segments[0].hs&&e<=o}invalidate(e){for(let[n,o]of this.cache)(n>=e||o.hs>=e)&&this.cache.delete(n)}entry(e,n,o){let r=e.segments[n],s=this.cache.get(o);if(s!==void 0&&s.hs===r.hs&&s.start===r.start)return s.scene;let a=o-qn,i={height:o,sub:ss,k:ss},u=a>r.hs?this.reduceFrom(e,this.entry(e,n,a),xt(e.events,a),o,i):this.reduceFrom(e,r.start,n===0?0:xt(e.events,r.hs),o,i);return this.cache.set(o,{hs:r.hs,start:r.start,scene:u}),u}reduceFrom(e,n,o,r,s){let a=e.events.slice(o,xt(e.events,Math.min(r,s.height)));return Vn({segments:[{hs:n.at.height,start:n}],events:a,layout:e.layout},s)}};function as(t,e,n){let o=new Set,r=new Set;for(let s of t.desks)Ar(e,s.ordinal)&&o.add(s.ordinal),s.lockbox&&r.add(s.ordinal);return{dashedFrom:n.live?null:e.at.height,dimmed:o,coarse:n.coarse,lockboxDesks:r}}var ls=256,is=Number.MAX_SAFE_INTEGER,cs=t=>`${t.height}.${t.sub}.${t.k}`,un=class{constructor(e,n,o,r,s){this.io=s;this.id=e,this.h0=o.h0,this.h1=o.h1,this.layoutNow=r,this.segments=[{hs:o.h1,start:n}],this.seekCache=new Lt(()=>this.view()),this.headReducer=new lt(n,()=>this.layoutNow)}id;h0;h1;layoutNow;segments;events=[];seekCache;headReducer;busy=!1;target=null;earlierWanted=!1;epoch=0;draining=Promise.resolve();get layout(){return this.layoutNow}setLayout(e){this.layoutNow=e}view(){return{segments:this.segments,events:this.events,layout:this.layoutNow}}head(){return this.headReducer.scene()}append(e,n){let o=[];for(let r of e){let s=this.events[this.events.length-1];if(!(s!==void 0&&Oe(r,s)<=0)){try{this.headReducer.push(r)}catch{continue}this.events.push(r),o.push(r)}}return this.h1=Math.max(this.h1,n),o}snapshot(e,n){this.epoch++,this.h0=Math.min(this.h0,n.h0),this.h1=n.h1,this.segments=[{hs:n.h1,start:e}],this.events=[],this.seekCache=new Lt(()=>this.view()),this.headReducer=new lt(e,()=>this.layoutNow)}top(){return Math.max(this.h1,this.events.length===0?Number.NEGATIVE_INFINITY:this.events[this.events.length-1].height)}holds(e){return Number.isSafeInteger(e)&&e>=this.segments[0].hs&&e<=this.top()}sceneAt(e){return this.holds(e)?this.seekCache.sceneAt({height:e,sub:is,k:is}):null}nextHeight(e){let n=this.events,o=0,r=n.length;for(;o<r;){let s=o+r>>>1;n[s].height>e?r=s:o=s+1}return o<n.length?n[o].height:null}loading(){return this.busy}canEarlier(){return this.h0>0&&!this.busy}want(e){return this.target=e,this.pump()}dropTarget(){this.target=null}earlier(){return this.h0>0&&(this.earlierWanted=!0),this.pump()}pump(){return this.busy||(this.draining=this.drain()),this.draining}async drain(){this.busy=!0,this.io.changed();try{for(let e=this.plan();e!==null;e=this.plan()){let n=this.epoch,o=await this.range(e,n);if(n===this.epoch){if(o===null){this.target=null,this.earlierWanted=!1;break}this.merge(o),e.earlier&&(this.earlierWanted=!1),this.io.changed()}}}finally{this.busy=!1,this.io.changed()}}plan(){let e=this.segments[0].hs,n=us(this.h0)-1,o=r=>e>r?{from:Math.max(n+1,e-(ls-1)),to:e,earlier:!1}:null;if(this.target!==null){let r=o(Math.max(this.target,n));if(r!==null)return r;this.target=null}return this.earlierWanted?this.h0<=0?(this.earlierWanted=!1,null):o(n)??{from:us(Math.max(0,this.h0-ls)),to:this.h0,earlier:!0}:null}async range(e,n){let o=[];for(let r=e.from;r<=e.to;){let s;try{s=await this.io.page(r,e.to)}catch{return null}if(n!==this.epoch||s===null||s.room!==this.id||s.from!==r||!Number.isSafeInteger(s.to)||s.to<r||s.to>e.to)return null;let a=s.from,i=s.to;if(!s.events.every(u=>u.height>=a&&u.height<=i))return null;o.push(s),r=s.to+1}return o}merge(e){this.io.merged(e);for(let r of e)this.segments.push({hs:r.from-1,start:r.start});this.segments.sort((r,s)=>r.hs-s.hs);let n=new Set(this.events.map(cs)),o=e.flatMap(r=>r.events).filter(r=>!n.has(cs(r)));o.length>0&&(this.events=[...o,...this.events].sort(Oe)),this.h0=Math.min(this.h0,Math.max(0,e[0].from-1))}};function us(t){return t===0?0:t+1}var dn=class{constructor(e,n){this.layout=n;this.shown=new lt(e,n)}shown;queue=[];reset(e){this.shown=new lt(e,this.layout),this.queue=[]}push(e){this.queue.push(...e)}queued(){return this.queue.length}scene(){return this.shown.scene()}beat(e){if(this.queue.length===0)return null;let n=new Set(this.queue.map(s=>s.height));if(Cr(n.size)){let s=this.queue[this.queue.length-1].height;return this.reset(e()),{kind:"snap",height:s,scene:this.scene()}}let o=this.queue[0].height,r=this.queue.filter(s=>s.height===o);this.queue=this.queue.filter(s=>s.height!==o);for(let s of r)try{this.shown.push(s)}catch{}return{kind:"beat",height:o,events:r,scene:this.scene()}}};var Gn=Object.freeze({UI_VIZ_STOPPED:Object.freeze({text:"The viewer stopped. Run /cowork view to open it again."}),UI_VIZ_LINK_EXPIRED:Object.freeze({text:"This link has expired. Run /cowork view again."}),UI_VIZ_LINK_REUSED:Object.freeze({text:"This link was opened twice, so the viewer stopped. If you did not open it twice, another program or user on this PC may have opened it. Run /cowork view again."}),UI_VIZ_NEED_LINK:Object.freeze({text:"Open the viewer with the link that /cowork view gives you."})}),ds=t=>typeof t=="object"&&t!==null&&!Array.isArray(t),fn=class{served={};answered=new Set;merged={en:Gn};asked(e){return this.answered.has(e)}accept(e,n){if(!ds(n)||!ds(n.templates))return!1;let o=qe.find(r=>r===n.lang);return o===void 0?!1:(this.served[o]=n.templates,this.answered.add(e),this.answered.add(o),this.merged={...this.served,en:{...Gn,...this.served.en}},!0)}has(e){return this.served[e]!==void 0||this.served.en!==void 0}can(e,n){return this.has(n)||Object.hasOwn(Gn,e)}render(e,n,o){return $o(this.merged,Un,e,n,"viz",o)}};var $n=t=>({height:t[0],sub:t[1],k:t[2]}),fs=t=>t===null?null:$n(t),tt=t=>"peer"in t?{peer:t.peer}:{seat:t.seat};function ii(t){switch(t.at){case"home":return{at:"home",spot:t.spot};case"chair":case"stool":case"beside":return{at:t.at,desk:t.desk};case"visitor":return{at:"visitor",desk:t.desk,tile:t.tile};case"facing":return{at:"facing",actor:tt(t.actor),desk:t.desk};case"behind":return{at:"behind",peer:t.peer}}}function hs(t){return{place:ii(t.place),pose:t.pose,lastPublish:fs(t.lastPublish),lastDesk:t.lastDesk,lastClaimOp:fs(t.lastClaimOp)}}function hn(t){let{at:e,...n}=t;return{height:e[0],sub:e[1],k:e[2],...structuredClone(n)}}function pn(t){let e=new Map;for(let[u,f]of t.characters)e.set(u,{...hs(f),ghost:f.ghost,absent:f.absent,frozen:f.frozen,slowedUntil:f.slowedUntil,rules:f.rules,credit:f.credit});let n=new Map;for(let[u,f]of t.pets)n.set(u,{...hs(f),owner:f.owner,variant:f.variant,live:f.live,ssCode:f.ssCode});let o=new Map;for(let[u,f]of t.desks)o.set(u,{lastEvent:f.lastEvent,chair:f.chair===null?null:tt(f.chair),visitors:f.visitors.map(tt),more:f.more,claims:[...f.claims]});let r=new Map;for(let[u,f]of t.claims){let c=f;r.set(u,{seat:c.seat,desk:c.desk,order:c.order,label:c.label===null?null:{simple:c.label.simple,qualname:c.label.qualname},granularity:c.granularity,lines:c.lines===null?null:[c.lines[0],c.lines[1]],stale:c.stale,reservedFor:c.reservedFor,grantee:c.grantee===null?null:tt(c.grantee),otherRules:c.otherRules,at:$n(c.at??t.at)})}let s=new Map;for(let[u,f]of t.requests)s.set(u,{from:tt(f.from),holder:tt(f.holder),desk:f.desk,status:f.status});let a=new Map;for(let[u,f]of t.boxes)a.set(u,{owner:tt(f.owner),desk:f.desk,holdKind:f.holdKind,residence:f.residence,state:f.state,localOnly:f.localOnly});let i=new Map;for(let[u,f]of t.bangs)i.set(u,{on:tt(f.on),desk:f.desk});return{at:$n(t.at),badge:t.badge,branchMovedAt:t.branchMovedAt,characters:e,pets:n,desks:o,claims:r,requests:s,boxes:a,bangs:i,beat:t.beat.map(hn)}}function ci(t,e){let n=t.kind==="big_table"?Tn:t.kind==="file"?t.path??`#${t.ordinal}`:t.kind==="folder"?`${t.plaque??`#${t.ordinal}`}/`:`${(t.zone===null?void 0:e[t.zone]?.key)??`#${t.ordinal}`}/${or}`;return Object.freeze({ordinal:t.ordinal,key:n,kind:t.kind,zone:t.zone,cell:t.cell,slot:t.slot,path:t.path,lockbox:t.lockbox,first:t.first})}function Wn(t){let e=t.zones.map(r=>({index:r.index,key:r.sign,cells:[...r.cells]})),n=t.desks.map(r=>ci(r,e)),o=new Map;for(let r of n)r.kind==="file"&&r.path!==null&&o.set(r.path,r.ordinal);return{version:t.version,zones:e,desks:n,homeOrder:[...t.homeOrder],deskOf:o}}function Xn(t,e){if(e.version<=t.version)return t;if(e.from_version!==t.version)return"reload";let n=t.zones.map(a=>({index:a.index,sign:a.sign,cells:[...a.cells]}));for(let a of e.zones){let i={index:a.index,sign:a.sign,cells:[...a.cells]};if(a.index<n.length&&n[a.index].sign===a.sign)n[a.index]=i;else if(a.index===n.length)n.push(i);else return"reload"}let o=[...t.desks];for(let a of e.desks){if(a.ordinal!==o.length)return"reload";o.push({...a})}let r=new Set(t.homeOrder),s=[...t.homeOrder];for(let a of e.homeOrder)r.has(a)||(r.add(a),s.push(a));return{version:e.version,zones:n,desks:o,homeOrder:s}}var A=Object.freeze({app:"app",top:"top",banner:"banner",status:"status",notice:"notice",lamp:"lamp",lampOk:"lamp-ok",lampWarn:"lamp-warn",lampDown:"lamp-down",main:"main",map:"map",rooms:"rooms",room:"room",office:"office",scroll:"scroll",caption:"caption",pixel:"pixel",log:"log",now:"now",filters:"filters",filter:"filter",cards:"cards",card:"card",cardSystem:"card-system",head:"head",swatch:"swatch",name:"name",text:"text",quote:"quote",chips:"chips",chip:"chip",meta:"meta",answers:"answers",newPill:"new-pill",rewind:"rewind",track:"track",ticks:"ticks",slider:"slider",position:"position",control:"control",livePill:"live-pill",liveOn:"live-on",liveOff:"live-off",controls:"controls",srOnly:"sr-only",people:"people",person:"person",hue0:"hue-0",hue1:"hue-1",hue2:"hue-2",hue3:"hue-3",hue4:"hue-4",hue5:"hue-5",hue6:"hue-6"}),Tt=Object.freeze([A.hue0,A.hue1,A.hue2,A.hue3,A.hue4,A.hue5,A.hue6]);function Z(t,e,n){let o=document.createElement(t);return e!==null&&(o.className=e),n!==void 0&&n.append(o),o}function de(t,e,n){let o=Z("button",t,e);return o.type="button",o.addEventListener("click",()=>n()),o}function Te(t,e){t.setAttribute("aria-pressed",String(e))}function Yn(t,e){return e===null?null:e.code==="UI_VIZ_HOLDING"?t(e.code,{label:e.label??"?"}):e.path===null?t("UI_VIZ_NOW_LAST_SHARED_TABLE",{height:e.height}):t(e.code,{path:e.path,height:e.height})}var ui="(prefers-reduced-motion: reduce)";function ps(t){let{root:e,canvas:n,people:o,live:r,t:s}=t;n.setAttribute("role","img"),r.setAttribute("aria-live","polite"),r.setAttribute("role","status");let a=window.matchMedia(ui),i=new Jt,u=!1,f=new Yt(Zn),c=null,h={s:null,characters:[],layout:null},w="",g=new Map,k=new Map,m=()=>i.reduced(a.matches),C=de(A.control,t.controls,()=>{i.toggle(a.matches),R(!0)}),b=de(A.control,t.controls,()=>{u=!u,Te(b,u),t.onMotion()});Te(b,!1);let R=se=>{let H=m();H?e.setAttribute("data-motion","reduced"):e.removeAttribute("data-motion"),Te(C,H),se&&t.onMotion()};a.addEventListener("change",()=>R(!0));let D=()=>{C.textContent=s("UI_VIZ_CTRL_REDUCED_MOTION"),b.textContent=s(u?"UI_VIZ_CTRL_PLAY":"UI_VIZ_CTRL_PAUSE"),w="",X()},X=()=>{let{s:se,characters:H,layout:P}=h;if(b.textContent=s(u?"UI_VIZ_CTRL_PLAY":"UI_VIZ_CTRL_PAUSE"),se===null||P===null){n.removeAttribute("aria-label"),o.replaceChildren(),w="",g.clear(),k.clear();return}let te=t.followed(),oe=Tr(se);n.setAttribute("aria-label",s("UI_VIZ_SCENE_SUMMARY",{people:oe.people,sessions:oe.sessions,open:oe.open,conflicts:oe.conflicts}));let Ee=Pr(se,H,P).map(ee=>{let Ce=[ee.name];ee.ph!==null&&Ce.push(s(ee.ph,{reason:se.characters.get(ee.handle)?.frozen??"?"}));let ne=Yn(s,ee.place);return ne!==null&&Ce.push(ne),{handle:ee.handle,person:ee.person,text:Ce.join(" · "),follow:[s("UI_VIZ_CTRL_FOLLOW"),ee.name].join(" · "),on:te===ee.person}}),he=JSON.stringify(Ee);if(he===w)return;w=he;let Be=[...g].find(([,ee])=>ee===document.activeElement)?.[0]??null,Ze=[...k].find(([,ee])=>ee===document.activeElement)?.[0]??null;g.clear(),k.clear(),o.replaceChildren(...Ee.map(ee=>{let Ce=Z("li",null),ne=de(A.person,Ce,()=>t.onPerson(ee.person));ne.textContent=ee.text,g.set(ee.handle,ne);let le=de(A.person,Ce,()=>t.onFollow(ee.person));return le.textContent=ee.follow,Te(le,ee.on),k.set(ee.handle,le),Ce})),Be!==null&&g.get(Be)?.focus({preventScroll:!0}),Ze!==null&&k.get(Ze)?.focus({preventScroll:!0})};return R(!1),{reduced:m,paused:()=>u,scene(se,H,P){h={s:se,characters:H,layout:P},X()},announce(se){let H=performance.now(),P=f.offer(se,H);P!==null?r.textContent=P:c===null&&(c=window.setTimeout(()=>{c=null;let te=f.flush(performance.now());te!==null&&(r.textContent=te)},Zn))},relabel:D,refresh:X}}var di=/^r[0-9A-HJKMNP-TV-Z]{8}$/,fi=/^(0|[1-9][0-9]{0,9})$/,Jn="X-Cowork-Session";function ms(t){if(typeof t!="number"||!Number.isSafeInteger(t))return null;let e=String(t);return fi.test(e)?e:null}function hi(t,e){switch(t.r){case"session":return fetch("/api/v1/session",{method:e.method,headers:e.headers,credentials:"omit",cache:"no-store",redirect:"error"});case"world":return fetch("/api/v1/world",{method:e.method,headers:e.headers,credentials:"omit",cache:"no-store",redirect:"error"});case"strings":{let n=t.lang;return typeof n!="string"||!qe.includes(n)?Promise.reject(new TypeError):fetch(`/api/v1/strings?lang=${n}`,{method:e.method,headers:e.headers,credentials:"omit",cache:"no-store",redirect:"error"})}case"timeline":{let n=t.room,o=ms(t.from),r=ms(t.to);return typeof n!="string"||!di.test(n)||o===null||r===null?Promise.reject(new TypeError):fetch(`/api/v1/rooms/${n}/timeline?from=${o}&to=${r}`,{method:e.method,headers:e.headers,credentials:"omit",cache:"no-store",redirect:"error"})}default:return Promise.reject(new TypeError)}}function gs(){try{let t=sessionStorage.getItem(Jn);if(t===null)return null;let e=JSON.parse(t);if(typeof e!="object"||e===null)return null;let n=e;return{session:typeof n.session=="string"?n.session:null,room:typeof n.room=="string"?n.room:null}}catch{return null}}function bs(){let t={session:null,room:null};return{async request(e,n){let o=await hi(e,n),r=null;try{r=await o.json()}catch{r=null}return{status:o.status,json:r}},async stream(e){let n=await fetch("/api/v1/stream",{method:"GET",headers:e,credentials:"omit",cache:"no-store",redirect:"error"}),o=n.body;if(o===null)return{status:n.status,read:()=>Promise.resolve(null),cancel:()=>{}};let r=o.getReader(),s=new TextDecoder,a=!1;return{status:n.status,async read(){if(a)return null;let i=await r.read();if(i.done){a=!0;let u=s.decode();return u===""?null:u}return s.decode(i.value,{stream:!0})},cancel(){a=!0,r.cancel().catch(()=>{})}}},timer(e,n){let o=setTimeout(()=>n(),e);return()=>clearTimeout(o)},storage:{get(){let e=gs();return e===null?{...t}:{session:e.session??t.session,room:e.room??t.room}},set(e){let n=gs()??t;t={session:e.session??n.session??t.session,room:e.room??n.room??t.room};try{sessionStorage.setItem(Jn,JSON.stringify(t))}catch{}},clear(){t={session:null,room:null};try{sessionStorage.removeItem(Jn)}catch{}}}}}var pi=Object.freeze(Object.assign(Object.create(null),{asked:"UI_VIZ_ICON_ASKED",queued_until_turn_end:"UI_VIZ_ICON_QUEUED",awaiting_human:"UI_VIZ_ICON_AWAITING_HUMAN",undeliverable:"UI_VIZ_ICON_UNDELIVERABLE",returned:"UI_VIZ_CHIP_ASKED_AGAIN"})),mi=Object.freeze([{group:"conversation",code:"UI_VIZ_FILTER_CONVERSATION"},{group:"activity",code:"UI_VIZ_FILTER_ACTIVITY"},{group:"conflict",code:"UI_VIZ_FILTER_CONFLICTS"},{group:"system",code:"UI_VIZ_FILTER_SYSTEM"}]),gi=4;function _s(t,e){let{t:n}=e,o=Z("section",A.now,t);o.hidden=!0;let r=Z("div",A.filters,t),s=Z("ul",A.cards,t),a=de(A.newPill,t,()=>{s.scrollTop=s.scrollHeight,a.hidden=!0});a.hidden=!0,s.addEventListener("scroll",()=>{D()&&(a.hidden=!0)});let i=new Set(["conversation","activity","conflict"]),u=!1,f=null,c=null,h=new Set,w={model:null,replay:!1,nowMono:0},g=null,k=de(A.filter,r,()=>{X(),e.changed()}),m=mi.map(y=>{let G=de(A.filter,r,()=>{y.group==="system"?u=!u:i.has(y.group)?i.delete(y.group):i.add(y.group),e.changed()});return{k:y,b:G}}),C=de(A.filter,r,()=>{f=null,e.changed()}),b=de(A.filter,r,()=>e.toggleFollow()),R=de(A.filter,r,()=>{c=null,e.changed()}),D=()=>s.scrollTop+s.clientHeight>=s.scrollHeight-gi,X=()=>{i.clear(),i.add("conversation"),i.add("activity"),i.add("conflict"),u=!1,f=null,c=null},se=()=>{k.textContent=n("UI_VIZ_FILTER_ALL"),Te(k,f===null&&c===null&&i.size===3);for(let{k:G,b:J}of m)J.textContent=n(G.code),Te(J,G.group==="system"?u:i.has(G.group));C.hidden=f===null,C.textContent=f===null?"":`${n("UI_VIZ_FILTER_PERSON")}: ${e.nameOf({peer:f})} ×`,Te(C,f!==null),b.hidden=f===null,b.textContent=n("UI_VIZ_CTRL_FOLLOW"),Te(b,f!==null&&e.following());let y=c===null?null:e.pathOfDesk(c);R.hidden=c===null,R.textContent=c===null?"":`${n("UI_VIZ_FILTER_FILE")}: ${y??`#${c}`} ×`,Te(R,c!==null)},H=new Map,P=new Map,te=(y,G,J,L)=>{let Y=Z("div",A.head,y);if(G!==null){let ae=e.hueOf(G),ye=Z("span",A.swatch,Y);ae!==null&&ae>=0&&ae<Tt.length&&ye.classList.add(Tt[ae]);let be=e.personOf(G),ue=de(A.name,Y,()=>{be!==null&&(f=be,e.changed())});ue.textContent=e.nameOf(G),H.set(`${L}|`,ue)}J!==null&&(Z("span",A.meta,Y).textContent=J)},oe=(y,G,J,L)=>{if(G.length===0&&J<=0)return;let Y=Z("div",A.chips,y);for(let ae of G){let ye=de(A.chip,Y,()=>{let be=e.deskOfPath(ae);be!==null&&(c=be,e.changed())});ye.textContent=ae,H.set(`${L}|${ae}`,ye)}J>0&&(Z("span",A.chip,Y).textContent=n("UI_VIZ_MORE",{n:J}))},Ee=(y,G)=>{let J=w.model;if(J===null)return;let L=J.seenLabel(G,w.nowMono,w.replay),Y=Z("div",A.meta,y);switch(L.kind){case"seen_ago":Y.textContent=n("UI_VIZ_SEEN_AGO",{n:L.n});break;case"before_open":Y.textContent=`#${L.height} · ${n("UI_VIZ_SEEN_BEFORE_OPEN")}`;break;case"height":Y.textContent=`#${L.height}`;break}},he=(y,G,J)=>{let L=Z("li",A.card);y.displayId!==null&&!P.has(y.displayId)&&P.set(y.displayId,L),y.group==="system"&&L.classList.add(A.cardSystem),y.detail!==null&&(L.title=y.detail),te(L,y.actor,y.displayId,y.id);let{code:Y,params:ae,quoted:ye}=cn(y,e.nameOf,e.deskNameOf);if(Z("div",A.text,L).textContent=n(Y,ae),ye!==null&&(Z("blockquote",A.quote,L).textContent=ye),J.length>0){let be=Z("div",A.chips,L);for(let ue of J){let j=pi[ue];j!==void 0&&(Z("span",A.chip,be).textContent=n(j))}}if(y.code!=="UI_VIZ_CARD_PUBLISH"&&oe(L,y.paths,0,y.id),Ee(L,y),G.length>0){let be=Z("ul",A.answers,L);for(let ue of G)be.append(he(ue,[],[]))}return L},Be=y=>{let G=Z("li",A.card),J=y.cards[0].id;te(G,y.actor,null,J);let L=y.cards.reduce((Y,ae)=>Y+ae.n,0);return Z("div",A.text,G).textContent=n("UI_VIZ_CARD_PUBLISH",{name:e.nameOf(y.actor),n:L}),oe(G,y.chips,y.more,J),Ee(G,y.cards[y.cards.length-1]),G},Ze=(y,G)=>{w={model:y,replay:G.replay,nowMono:G.nowMono},se();let J=y===null?[]:y.rows(ee()),L=y===null?"":`${e.version()}|${y.key(J,G.nowMono,G.replay)}`;if(g!==null&&g.model===y&&g.key===L)return;g={model:y,key:L};let Y=D(),ae=[...H].find(([,j])=>j===document.activeElement)?.[0]??null;H=new Map,P=new Map;let ye=J.map(j=>j.kind==="card"?he(j.card,j.answers,j.chips):Be(j));s.replaceChildren(...ye),ae!==null&&H.get(ae)?.focus({preventScroll:!0});let be=new Set;for(let j of J)for(let _e of j.kind==="card"?[j.card,...j.answers]:j.cards)be.add(_e.id);let ue=[...be].some(j=>!h.has(j));h=be,Y?s.scrollTop=s.scrollHeight:ue&&(a.hidden=!1)},ee=()=>({peer:f,desk:c,groups:new Set(i),system:u}),Ce=null,ne="",le=new Map,F=(y,G,J)=>{if(G.link===null)return;let L=G.link,Y=de(A.chip,y,()=>{if(G.row==="holding"){let ye=e.deskOfPath(L);if(ye===null)return;c=ye,e.changed();return}let ae=P.get(L);ae!==void 0&&(s.scrollTop+=ae.getBoundingClientRect().top-s.getBoundingClientRect().top-s.clientTop)});Y.textContent=L,le.set(J,Y)},pe=(y,G,J)=>{if(y.row==="header"){let Y=Z("div",A.head),ae=Z("span",A.swatch,Y);J.hue!==null&&J.hue>=0&&J.hue<Tt.length&&ae.classList.add(Tt[J.hue]);let ye=de(A.chip,Y,()=>e.recentre());ye.textContent=n(y.code,y.params),le.set(`${G}`,ye),y.label!==null&&(Z("span",A.meta,Y).textContent=n(y.label,{reason:J.reason}));let be=de(A.filter,Y,()=>e.toggleFollow());return be.textContent=n("UI_VIZ_CTRL_FOLLOW"),Te(be,!0),le.set(`${G}|`,be),Y}let L=Z("div",A.text);return Z("span",null,L).textContent=n(y.code,y.params),y.row==="holding"&&y.label!==null&&(L.title=n(y.label)),(y.row==="asks"||y.row==="asked_by")&&y.label!==null&&(Z("span",A.meta,L).textContent=n(y.label)),F(L,y,`${G}|${y.row}`),L},ve=()=>{let y=Ce;o.hidden=y===null;let G=y===null?"":JSON.stringify(y);if(G===ne)return;ne=G;let J=[...le].find(([,Y])=>Y===document.activeElement)?.[0]??null;if(le=new Map,y===null){o.removeAttribute("aria-label"),o.replaceChildren();return}let L=y.rows.find(Y=>Y.row==="header");L!==void 0&&o.setAttribute("aria-label",n(L.code,L.params)),o.replaceChildren(...y.rows.map((Y,ae)=>pe(Y,ae,y))),J!==null&&le.get(J)?.focus({preventScroll:!0})};return{render:Ze,filter:ee,person(y){f=y},desk(y){c=y},clear:X,now(y){Ce=y,ve()},relabel(){a.textContent=n("UI_VIZ_NEW_PILL"),g=null,ne="",Ze(w.model,w),ve()}}}function Me(t){return Object.freeze([parseInt(t.slice(1,3),16),parseInt(t.slice(3,5),16),parseInt(t.slice(5,7),16)])}var ys=Me("#000000"),bi=Me("#FFFFFF"),_i=Object.freeze(["#D97757","#E69F00","#56B4E9","#009E73","#F0E442","#0072B2","#CC79A7"].map(Me)),Gu=Object.freeze(["APRICOT","AMBER","SKY","GREEN","LEMON","BLUE","PINK"]),wi=Object.freeze(["BEANIE","HEADPHONES","SUNGLASSES","SCARF","SPROUT","CAP","BOW","GLASSES"]),ke=Object.freeze({cheek:Me("#F2B49A"),eyeWhite:Me("#FFFFFF"),pupil:Me("#1A1A1A"),lens:Me("#59C3FF")}),Re=Object.freeze({floorA:Me("#3A3346"),floorB:Me("#342E40"),wall:Me("#22222C"),deskA:Me("#6B4A2E"),deskB:Me("#8A6440"),monitor:Me("#2B2B38"),screenIdle:Me("#59C3FF"),screenPublished:Me("#7FE0A0"),accent:Me("#D97757")}),U=(t,e)=>Object.freeze([Me(t),Me(e)]),Ai=Object.freeze([{main:U("#3E7CB1","#2A5578"),alt:U("#6A3FA0","#4B2C6B")},{main:U("#E4E4E4","#333344"),alt:U("#5B3A8E","#D9D9D9")},{main:U("#222222","#222222"),alt:U("#F4F1E8","#F4F1E8")},{main:U("#C8463D","#8E2E28"),alt:U("#1F4F4F","#143838")},{main:U("#7BC043","#3E7A2A"),alt:U("#F7F3EA","#3E7A2A")},{main:U("#2F5D8A","#F4F1E8"),alt:U("#D9D9D9","#2D2D2D")},{main:U("#E8485F","#9E2A44"),alt:U("#F7F3EA","#9E2A44")},{main:U("#3A2C24","#3A2C24"),alt:U("#F4F1E8","#F4F1E8")}].map(t=>Object.freeze(t))),I={red:"#E04A3F",deepRed:"#9E2A2A",orange:"#F08A24",green:"#5CC86A",gold:"#F2C14E",darkGold:"#B8862E",yellow:"#F0E442",ice:"#BDEBFF",grey:"#9AA0AE",darkGrey:"#5A5F6E",light:"#D9D9D9",wood:"#A0703A",card:"#C89858",tape:"#E8D8A8",purple:"#8E6BD8",badgeBlue:"#3E7CB1",pink:"#F06EA9",cyan:"#59C3FF",white:"#FFFFFF",skin:"#F2B49A",sage:"#8FB08A",apricot:"#D97757"},Ge=Object.freeze({queued:U(I.gold,I.wood),asked:U(I.white,I.white),awaiting_human:U(I.skin,I.skin),undeliverable:U(I.grey,I.red),accepted:U(I.skin,I.green),declined:U(I.red,I.red),later:U(I.white,I.grey),daemon:U(I.grey,I.grey),wake:U(I.red,I.red),flag:U(I.green,I.wood),tick:U(I.green,I.green),star:U(I.gold,I.gold),snowflake:U(I.ice,I.ice),door:U(I.wood,I.gold),speech:U(I.white,I.white),bang:U(I.red,I.deepRed),snail:U(I.orange,I.sage),ice:U(I.ice,I.ice),paused:U(I.white,I.darkGrey),zzz:U(I.white,I.white),parcel:U(I.card,I.tape),cart:U(I.grey,I.darkGrey),lockbox:U(I.grey,I.gold),bin:U(I.grey,I.grey),lock:U(I.gold,I.grey),keyboard:U(I.light,I.darkGrey),clipboard:U(I.wood,I.white),bolt:U(I.yellow,I.gold),version:U(I.white,I.badgeBlue),rules:U(I.white,I.purple),credit:U(I.gold,I.darkGold),health:U(I.gold,I.gold),plane:U(I.white,I.grey),sparkle:U(I.white,I.gold),confetti:U(I.pink,I.cyan),stamp:U(I.red,I.red),sign:U(I.wood,I.white),cabinet:U(I.grey,I.grey),more:U(I.white,I.darkGrey),caught_up:U(I.green,I.green),you:U(I.apricot,I.white),think:U(I.white,I.white)}),ks=U(I.orange,I.orange);function Xe(t,e,n){return[Math.round(t[0]+(e[0]-t[0])*n),Math.round(t[1]+(e[1]-t[1])*n),Math.round(t[2]+(e[2]-t[2])*n)]}var yi=[[.4124564,.3575761,.1804375],[.2126729,.7151522,.072175],[.0193339,.119192,.9503041]],ki=[[3.2404542,-1.5371385,-.4985314],[-.969266,1.8760108,.041556],[.0556434,-.2040259,1.0572252]],yt=[.95047,1,1.08883],Is=216/24389,Ss=24389/27;function Qn(t){let e=t/255;return e<=.04045?e/12.92:Math.pow((e+.055)/1.055,2.4)}function eo(t){let e=t<=.0031308?12.92*t:1.055*Math.pow(t,.4166666666666667)-.055;return Math.round(Math.min(1,Math.max(0,e))*255)}function Es(t,e){return[t[0][0]*e[0]+t[0][1]*e[1]+t[0][2]*e[2],t[1][0]*e[0]+t[1][1]*e[1]+t[1][2]*e[2],t[2][0]*e[0]+t[2][1]*e[1]+t[2][2]*e[2]]}var to=t=>t>Is?Math.cbrt(t):(Ss*t+16)/116,no=t=>{let e=t*t*t;return e>Is?e:(116*t-16)/Ss};function We(t){let[e,n,o]=Es(yi,[Qn(t[0]),Qn(t[1]),Qn(t[2])]),r=to(e/yt[0]),s=to(n/yt[1]),a=to(o/yt[2]);return{L:116*s-16,a:500*(r-s),b:200*(s-a)}}function Ii(t){let e=(t.L+16)/116,n=e+t.a/500,o=e-t.b/200,[r,s,a]=Es(ki,[no(n)*yt[0],no(e)*yt[1],no(o)*yt[2]]);return[eo(r),eo(s),eo(a)]}var ct=Math.PI/180,ws=(t,e)=>{if(e===0&&t===0)return 0;let n=Math.atan2(t,e)/ct;return n<0?n+360:n};function Nt(t,e){let n=Math.hypot(t.a,t.b),o=Math.hypot(e.a,e.b),r=(n+o)/2,s=Math.pow(r,7),a=.5*(1-Math.sqrt(s/(s+Math.pow(25,7)))),i=(1+a)*t.a,u=(1+a)*e.a,f=Math.hypot(i,t.b),c=Math.hypot(u,e.b),h=ws(t.b,i),w=ws(e.b,u),g=e.L-t.L,k=c-f,m=0;f*c!==0&&(m=w-h,m>180?m-=360:m<-180&&(m+=360));let C=2*Math.sqrt(f*c)*Math.sin(m/2*ct),b=(t.L+e.L)/2,R=(f+c)/2,D=h+w;f*c!==0&&(Math.abs(h-w)<=180?D=(h+w)/2:D=h+w<360?(h+w+360)/2:(h+w-360)/2);let X=1-.17*Math.cos((D-30)*ct)+.24*Math.cos(2*D*ct)+.32*Math.cos((3*D+6)*ct)-.2*Math.cos((4*D-63)*ct),se=30*Math.exp(-Math.pow((D-275)/25,2)),H=Math.pow(R,7),P=2*Math.sqrt(H/(H+Math.pow(25,7))),te=1+.015*Math.pow(b-50,2)/Math.sqrt(20+Math.pow(b-50,2)),oe=1+.045*R,Ee=1+.015*R*X,he=-Math.sin(2*se*ct)*P;return Math.sqrt((g/te)**2+(k/oe)**2+(C/Ee)**2+he*(k/oe)*(C/Ee))}var Si=.35,Rs=.35,Ei=20,Ri=15,vi=10,oo=15,ro=55,so=80;function As(t,e){let n=We(t),o=We(Xe(t,ys,Rs));return{outline:e.every(r=>Nt(o,We(r))>=Ei),eye:Nt(We(ke.eyeWhite),n)>=Ri,cheek:Nt(We(ke.cheek),n)>=vi}}function Oi(t,e=[Re.floorA,Re.floorB]){let n=As(t,e);if(n.outline&&n.eye&&n.cheek)return t;let o=We(t),r=n.outline?-1:1;for(let s=1;;s++){let a=o.L+r*s;if(r>0?a>so:a<ro)break;if(a<ro||a>so)continue;let i=Ii({L:a,a:o.a,b:o.b}),u=As(i,e);if(u.outline&&u.eye&&u.cheek)return i}throw new RangeError(`palette: no L* in ${ro}-${so} makes rgb(${t.join(", ")}) pass the scene-contrast tests`)}function Mi(){let t=_i.map(n=>Oi(n)),e=t.map(n=>{let o=We(n),r=Xe(n,bi,Si),s=Xe(n,ys,Rs);return Ai.map((a,i)=>{let u=a.main;if(Nt(We(a.main[0]),o)<oo){if(Nt(We(a.alt[0]),o)<oo)throw new RangeError(`palette: neither tone pair of ${wi[i]} clears ΔE ${oo} against rgb(${n.join(", ")})`);u=a.alt}return{body:n,highlight:r,outline:s,accessory:u}})});return{bodies:t,characters:e}}function Ci(t){for(let e of t.characters){for(let n of e)Object.freeze(n);Object.freeze(e)}return Object.freeze(t.characters),Object.freeze(t.bodies),Object.freeze(t)}var Dt=Ci(Mi());var V=t=>Object.freeze([...t]),ce=(t,e)=>Array.from({length:e},()=>t),Ye=V(["................",".....oooooo.....","...oobbbbbboo...","..obbhhbbbbbbo..","..obhhbbbbbbbo..",".obbbbbbbbbbbbo.",".obbwkbbbbwkbbo.",".obbwkbbbbwkbbo.",".obcbbbbbbbbcbo.",".obbbbbkkbbbbbo.","..obbbbbbbbbbo..","..obbbbbbbbbbo..","...oobbbbbboo...","....ofo..ofo....","....ooo..ooo....","................"]),nt=t=>new Map(Object.entries(t).map(([e,n])=>[Number(e),n])),vs=Object.freeze({beanie:nt({0:"......aaaa......",1:"....aaaaaaaa....",2:"...AAAAAAAAAA..."}),headphones:nt({1:".....AAAAAA.....",5:"aa............aa",6:"aA............Aa",7:"aA............Aa",8:"aa............aa"}),sunglasses:nt({6:"...AllAAAAllA...",7:"....ll....ll...."}),scarf:nt({10:"..aaaaaaaaaaaa..",11:"..........aa....",12:"..........aA...."}),sprout:nt({0:"......aaAaa....."}),cap:nt({1:".....AAAAAA.....",2:"...aaaaaaaaaa...",3:"..........aaaaa."}),bow:nt({1:"..aAa...........",2:"...a............"}),glasses:nt({5:"...AAAA..AAAA...",6:"...A..AAAA..A...",7:"...A..A..A..A...",8:"...AAAA..AAAA..."})}),Os=V(["..oooo..",".obhhbo.","obhbbbbo","obkbbkbo","obcbbcbo","obbbbbbo",".oobboo.","..o..o.."]),Ms=Object.freeze([null,V(["aa"]),V(["A"]),V([".a.","aAa",".a."])]),Cs=Object.freeze([["www","w.w","w.w","w.w","www"],[".w.","ww.",".w.",".w.","www"],["www","..w","www","w..","www"],["www","..w",".ww","..w","www"],["w.w","w.w","www","..w","..w"],["www","w..","www","..w","www"],["www","w..","www","w.w","www"],["www","..w",".w.",".w.",".w."],["www","w.w","www","w.w","www"],["www","w.w","www","..w","www"]].map(V)),Ae=Object.freeze({queued:V(["AAAAAAAA",".waaaaw.","..waaw..","...ww...","...ww...","..w..w..",".waaaaw.","AAAAAAAA"]),asked:V(["..wwww..",".ww..ww.",".....ww.","....ww..","...ww...","...ww...","........","...ww..."]),awaiting_human:V([".a.a.a..",".a.a.a.a",".a.a.a.a",".aaaaaaa",".aaaaaa.","..aaaaa.","..aaaa..","..aaaa.."]),undeliverable:V(["........",".aaaaa..","aoooooa.","aaaaaaaA","aaaaaaaA","aaaaaaa.","...a....","...a...."]),accepted:V(["....a...","...aa...","...aa...","AAaaaaa.","AAaaaaaa","AAaaaaa.","AAaaaaa.","AA.aaa.."]),declined:V(["aa....aa","aaa..aaa",".aaaaaa.","..aaaa..","..aaaa..",".aaaaaa.","aaa..aaa","aa....aa"]),later:V(["..AAAA..",".AwwwwA.","AwwwowwA","AwwwowwA","AwwwoowA","AwwwwwwA",".AwwwwA.","..AAAA.."]),daemon:V(["...aa...",".a.aa.a.","..aaaa..","aaaooaaa","aaaooaaa","..aaaa..",".a.aa.a.","...aa..."]),wake:V(["aa....aa","a.aaaa.a",".awwwwa.","awwowwwa","awwooowa","awwwwwwa",".aaaaaa.",".a....a."]),flag:V(["Aawaw...","Awawaw..","Aawawa..","Awawa...","A.......","A.......","A.......","AA......"]),tick:V(["........",".......a","......aa","a....aa.","aa..aa..",".aaaa...","..aa....","........"]),star:V(["...aa...","...aa...","aaaaaaaa",".aaaaaa.","..aaaa..",".aaaaaa.",".aa..aa.","a......a"]),snowflake:V(["...a....",".a.a.a..","..aaa...","aaaaaaa.","..aaa...",".a.a.a..","...a....","........"]),door:V([".aaaaaa.",".aoaaoa.",".aoaaoa.",".aaaaaa.",".aaaaAa.",".aoaaoa.",".aoaaoa.",".aaaaaa."]),speech:V([".wwwwww.","wwwwwwww","wwwwwwww","wwwwwwww",".wwwwww.","..ww....",".w......","........"]),bang:V(["...aa...","...aa...","...aa...","...aa...","...aA...","........","...aa...","...aa..."]),snail:V(["........","A.A.....","A.A.aaa.",".AAaAAaa",".AAaaAaa",".AAAaaaa",".AAAAAAA","........"]),ice:V(["llllllll","lwwaaaal","lwaaaaal","laaaaaal","laaaaaal","laaaaawl","laaaawwl","llllllll"]),paused:V(["aaaaaaaa","aaoaaoaa","aaoaaoaa","aaoaaoaa","aaaaaaaa","...AA...","...AA...","...AA..."]),zzz:V(["....wwww","......w.",".....w..","....wwww","www.....","..w.....",".w......","www....."]),parcel:V(["........","aaaAaaaa","aaaAaaaa","AAAAAAAA","aaaAaaaa","aaaAaaaa","aaaAaaaa","........"]),cart:V(["a.......",".a......",".aaaaaaa",".aaaaaaa",".aaaaaa.",".a......",".aaaaaa.","..A..A.."]),lockbox:V(["........",".aaaaaa.","aaaaaaaa","aaaAAaaa","aaaAAaaa","aaaaaaaa",".aaaaaa.","........"]),bin:V(["...aa...","aaaaaaaa",".aaaaaa.",".a.aa.a.",".a.aa.a.",".a.aa.a.",".aaaaaa.","........"]),lock:V(["..AAAA..",".A....A.",".A....A.","aaaaaaaa","aaaooaaa","aaaooaaa","aaaaaaaa","........"]),keyboard:V(["........","........","AAAAAAAA","AaAaAaAA","AAaAaAaA","AaaaaaaA","AAAAAAAA","........"]),clipboard:V(["aAa","awa","aaa"]),bolt:V([".aa",".a.","aa."]),version:V([".AAAAAA.","AAAAAAAA","AwAAAAwA","AwAAAAwA","AAwAAwAA","AAAwwAAA","AAAAAAAA",".AAAAAA."]),rules:V([".AAAAAA.","AAAAAwAA","AwwwwwwA","AAAAwAAA","AwwwwwwA","AAwAAAAA","AAAAAAAA",".AAAAAA."]),credit:V(["..aaaa..",".aaaaaa.","aaaAAaaa","aaAaaaaa","aaAaaaaa","aaaAAaaa",".aaaaaa.","..aaaa.."]),health:V(["...aa...","...aa...","..aooa..","..aooa..",".aaooaa.",".aaaaaa.","aaaooaaa","aaaaaaaa"]),plane:V([".......w",".....www","...wwwAw","wwwwwAw.","..AAAww.","...Aww..","...Aw...","...A...."]),sparkle:V(["...A....","...A....","..AwA...","AAwwwAA.","..AwA...","...A....","...A....","........"]),confetti:V(["a...A..w","..w...a.",".A..a...","....w.A.","a.A.....","...w..a.",".a...A..","w..a...A"]),stamp:V(["..aaaa..",".a....a.","a.a..a.a","a..aa..a","a..aa..a","a.a..a.a",".a....a.","..aaaa.."]),sign:V(["AAAAAA..","AAAAAAA.","AAAAAAAA","AAAAAAA.","AAAAAA..","...a....","...a....","...a...."]),cabinet:V([".aaaaaa.",".aaooaa.",".aaaaaa.",".oooooo.",".aaaaaa.",".aaooaa.",".aaaaaa.",".a....a."]),more:V([".AAAAAA.","AAAwwAAA","AAAwwAAA","AwwwwwwA","AwwwwwwA","AAAwwAAA","AAAwwAAA",".AAAAAA."]),caught_up:V(["........","a...a...","aa..aa..","aaa.aaa.","aaa.aaa.","aa..aa..","a...a...","........"]),you:V(["..aaaa..","..aaaa..","..aaaa..","aaaaaaaa",".aaaaaa.","..aaaa..","...aa...","........"]),think:V(["........","........","........","ww.ww.ww","ww.ww.ww","........","........","........"])}),Ve=Object.freeze({floorA:V(ce("aaaaaaaaaaaaaaaa",16)),floorB:V(ce("AAAAAAAAAAAAAAAA",16)),wall:V([...ce("oooooooooooooooo",12),...ce("kkkkkkkkkkkkkkkk",2),...ce("bbbbbbbbbbbbbbbb",2)]),door:V(["oooooooooooooooo",...ce("oohhhhhhhhhhhhoo",1),...ce("oohbbbbbbbbbbhoo",6),"oohbbbbbbbbhbhoo",...ce("oohbbbbbbbbbbhoo",5),...ce("oohhhhhhhhhhhhoo",2)]),desk:V([...ce("h".repeat(32),4),...ce("b".repeat(32),8),...ce(`.bb${".".repeat(26)}bb.`,4)]),monitor:V(["kkkkkkkkkkkk",...ce("kllllllllllk",5),"kkkkkkkkkkkk",".....kk.....","....kkkk...."]),chair:V([...ce("................",3),"....oooooooo....",...ce("....ohhhhhho....",3),"...oooooooooo...","...ohhhhhhhho...","...oooooooooo...",...ce("....o......o....",2),...ce("................",4)]),bigTable:V([`.${"h".repeat(62)}.`,...ce(`b${"h".repeat(62)}b`,21),...ce("b".repeat(64),6),...ce(`.bb${".".repeat(58)}bb.`,4)]),signPlate:V([...ce("................",2),"hhhhhhhhhhhhhhhh",...ce("kkkkkkkkkkkkkkkk",7),"hhhhhhhhhhhhhhhh",...ce("................",5)]),plaque:V(["h".repeat(20),...ce(`h${"k".repeat(18)}h`,4),"h".repeat(20)]),shelf:V(["b".repeat(32),...ce("blhkhlhkhlhkhlhkhlhkhlhkhlhkhlhb",6),"b".repeat(32),...ce("bhklhhklhhklhhklhhklhhklhhklhhkb",6),"b".repeat(32),`.b${".".repeat(28)}b.`])});function ao(t,e){return t!=="squash"||e>3?e:e===3?null:e+1}var xi=V(Ye.reduce((t,e,n)=>{let o=ao("squash",n);return o!==null&&(t[o]=e),t},["................"])),Li=V(Ye.map((t,e)=>e===6?t.replace(/[wk]/g,"b"):e===7?t.replace(/[wk]/g,"o"):t)),Ti=Object.freeze({idle0:Object.freeze({map:Ye,dy:0}),idle1:Object.freeze({map:Ye,dy:-1}),squash:Object.freeze({map:xi,dy:0}),rise:Object.freeze({map:Ye,dy:-2}),peak:Object.freeze({map:Ye,dy:-3}),land:Object.freeze({map:Ye,dy:-1}),eyesClosed:Object.freeze({map:Li,dy:0})});function lo(t){return Ti[t]}function St(t,e){if(!Number.isSafeInteger(t)||!Number.isSafeInteger(e)||t<0||e<0)throw new RangeError(`rgba: no buffer of ${t} x ${e}`);return{w:t,h:e,data:new Uint8ClampedArray(t*e*4)}}function Ps(t,e,n,o,r){let s=t.data,a=(n*t.w+e)*4,i=s[a+3];if(r>=255||i===0){s[a]=o[0],s[a+1]=o[1],s[a+2]=o[2],s[a+3]=Math.min(255,r);return}let u=i*(255-r),f=r*255+u;for(let c=0;c<3;c++)s[a+c]=Math.round((o[c]*r*255+s[a+c]*u)/f);s[a+3]=Math.round(f/255)}function Ne(t,e,n,o,r,s,a){let i=Math.round(o),u=Math.round(r);for(let f=0;f<e.length;f++){let c=u+f;if(c<0||c>=t.h)continue;let h=e[f],w=h.length;for(let g=0;g<w;g++){let k=i+g;if(k<0||k>=t.w)continue;let m=h[s?w-1-g:g];if(m===".")continue;let C=n(m);C!==null&&Ps(t,k,c,C,a)}}}function Ie(t,e,n,o,r,s=!1){Ne(t,e,n,o,r,s,255)}function ut(t){switch(t){case"a":return Re.floorA;case"A":return Re.floorB;case"o":return Re.wall;case"b":return Re.deskA;case"h":return Re.deskB;case"k":return Re.monitor;case"l":return Re.screenIdle;default:return null}}var Ni=.5;function xs(t){let e=ut(t);return e===null?null:Xe(e,Re.wall,Ni)}function ho(t){return e=>e==="a"?t[0]:e==="A"?t[1]:e==="o"?ke.pupil:e==="w"?ke.eyeWhite:e==="l"?ke.lens:null}function De(t){return ho(Ge[t])}var po=t=>t==="w"?ke.eyeWhite:null;function Di(t){let e=Math.round((299*t[0]+587*t[1]+114*t[2])/1e3);return[e,e,e]}function Pi(t,e,n){let o=r=>{switch(r){case"o":case"f":return n;case"b":return t.body;case"h":return t.highlight;case"c":return ke.cheek;case"w":return ke.eyeWhite;case"k":return ke.pupil;case"a":return t.accessory[0];case"A":return t.accessory[1];case"l":return ke.lens;default:return null}};return e?r=>{let s=o(r);return s===null?null:Di(s)}:o}var Vi=Object.freeze(["beanie","headphones","sunglasses","scarf","sprout","cap","bow","glasses"]);function Vs(t){let e=t!==void 0&&Number.isInteger(t.hue)&&t.hue>=0&&t.hue<Dt.characters.length,n=Dt.characters[e?t.hue:0],r=t!==void 0&&Number.isInteger(t.accessory)&&t.accessory>=0&&t.accessory<n.length?t.accessory:0;return{colours:n[r],accessory:Vi[r]}}var uo=10,Us=-5,Ui=12,Zi=6,Fi=6,Bi=12,zi=4,Hi=6,ji=2*_,Ki=_;function qi(t,e,n,o,r,s){let a=[];for(let i=0;i<o;i++)a.push([e+i,n]);for(let i=1;i<r;i++)a.push([e+o-1,n+i]);for(let i=o-2;i>=0;i--)a.push([e+i,n+r-1]);for(let i=r-2;i>=1;i--)a.push([e,n+i]);a.forEach(([i,u],f)=>{!(f>>1&1)&&i>=0&&u>=0&&i<t.w&&u<t.h&&Ps(t,i,u,s,255)})}function Zs(t){let e=[...String(t)].map(n=>Cs[n.charCodeAt(0)-48]);return Array.from({length:5},(n,o)=>e.map(r=>r[o]).join("."))}function Fs(t,e){let{w:n,h:o}=et(t),r=St(n*_,o*_);for(let u=0;u<o;u++)for(let f=0;f<n;f++)Ie(r,(f+u)%2===0?Ve.floorA:Ve.floorB,ut,f*_,u*_);for(let u=0;u<n;u++)Ie(r,u===ge.x?Ve.door:Ve.wall,ut,u*_,ge.y*_);for(let u of t.zones)for(let f of u.cells){let c=mt(f);for(let h=0;h<Hi;h++)Ie(r,Ve.signPlate,ut,(c.x+h)*_,c.y*_)}let s=Le(t,Fe),a=e.dimmed.has(Fe)?xs:ut;if(Ie(r,Ve.bigTable,a,s.desk[0].x*_,s.desk[0].y*_),Ie(r,Ve.chair,a,s.chair.x*_,s.chair.y*_),e.coarse){for(let u of t.zones){let f=u.cells[0];if(f===void 0)continue;let c=mt(f),h=(c.x+1)*_,w=(c.y+3)*_;Ie(r,Ve.bigTable,ut,h,w);let g=Zs(t.desks.filter(k=>k.zone===u.index).length);Ie(r,g,po,h+32-Math.floor(g[0].length/2),w+10)}return r}let i=e.dashedFrom===null?null:{height:e.dashedFrom,sub:0,k:0};for(let u of t.desks){if(u.kind==="big_table"||u.cell===null||u.slot===null)continue;let f=Le(t,u.ordinal),c=f.desk[0].x*_,h=f.desk[0].y*_;if(cr(u,i)){qi(r,c,h,ji,Ki,Re.deskB);continue}let w=e.dimmed.has(u.ordinal)?xs:ut;Ie(r,Ve.chair,w,f.chair.x*_,f.chair.y*_),u.kind==="shelf"?Ie(r,Ve.shelf,w,c,h):(Ie(r,Ve.desk,w,c,h),Ie(r,Ve.monitor,w,c+uo,h+Us)),e.lockboxDesks.has(u.ordinal)?Ie(r,Ae.lock,De("lock"),c+Bi,h+zi):Ie(r,Ve.plaque,w,c+Zi,h+Fi)}return r}function Pt(t,e,n){if(t.at!=="home"&&t.at!=="behind"&&!kt(e,t.desk))return{x:ge.x,y:ge.y};switch(t.at){case"home":return ir(t.spot);case"chair":return Le(e,t.desk).chair;case"stool":return Le(e,t.desk).visitors[0];case"visitor":{let o=Le(e,t.desk).visitors;return o[Math.min(Math.max(0,t.tile),o.length-1)]??o[0]}case"beside":{let o=Le(e,t.desk).visitors;return o[Math.min(n.desks.get(t.desk)?.visitors.length??0,o.length-1)]}case"facing":{let o=Le(e,t.desk).chair;for(let[r,s]of[[0,1],[-1,0],[1,0],[0,-1]]){let a={x:o.x+r,y:o.y+s};if(!gt(e,a))return a}return o}case"behind":{let o=n.characters.get(t.peer);if(o===void 0||o.place.at==="behind")return{x:ge.x,y:ge.y};let r=Pt(o.place,e,n),s={x:r.x,y:r.y+1};if(!gt(e,s))return s;let a={x:r.x,y:r.y-1};return gt(e,a)?r:a}}}var Gi=128,$i=128,Wi=80,dt=8,It=1,Xi=2,Yi=8,Ls=4,Ji=8,Ts=4,Qi=Object.freeze(["ww","ww"]),je=t=>({icon:t,tones:Ge[t],jump:!1}),Ns=Object.freeze({queued_until_turn_end:"queued",asked:"asked",awaiting_human:"awaiting_human",undeliverable:"undeliverable"}),Ds=Object.freeze({accept:"accepted",grant:"accepted",decline:"declined",later:"later"});function ec(t){let e={pops:new Map,exclaim:new Map,published:new Set},n=(o,r)=>{if(r===void 0)return;let s=e.pops.get(o);s===void 0?e.pops.set(o,[r]):s.push(r)};for(let o of t)switch(o.kind){case"person_badge":o.on&&(o.badge==="version"||o.badge==="health")&&n(q(o.actor),o.badge);break;case"publish":e.published.add(q(o.actor)),o.origin==="wake"&&n(q(o.actor),"wake");break;case"pet_spawn":n(q({seat:o.seat}),"think");break;case"request_status":n(q(o.holder),Object.hasOwn(Ns,o.status)?Ns[o.status]:void 0);break;case"answer":n(q(o.holder),o.by==="daemon"?"daemon":Object.hasOwn(Ds,o.verb)?Ds[o.verb]:void 0);break;case"request_open":o.requestKind==="handoff"&&n(q(o.from),"parcel");break;case"conflict":e.exclaim.set(q(o.on),Ge.bang);break;case"person_bang":e.exclaim.set(q({peer:o.peer}),ks);break;default:break}return e}function Bs(t,e,n,o,r){e.forEach((s,a)=>Ne(t,Ae[s.icon],ho(s.tones),n+a*(dt+It),o-(s.jump?Xi:0),!1,r))}var tc=t=>t*(dt+It)-It;function zs(t,e){let n=t.marks.exclaim.get(e);return n!==void 0?{icon:"bang",tones:n,jump:!t.phase.reduced}:t.bangOn.has(e)?je("bang"):null}var io=9,nc=4,oc=Object.freeze(Ye.map((t,e)=>e===6?t.replace(/k/g,"w"):e===7?t.replace(/w/g,"k"):t)),rc=Object.freeze(["aaaAAaaa","aaaAAaaa","aaaAAaaa"]),sc=4,ac=9;function Hs(t,e){let n=t==="idle0"?1:t==="idle1"?-1:0;return e?-n:n}function fo(t,e,n,o,r,s,a,i,u){if(u===0){Ne(t,e,n,o,r,s,a);return}Ne(t,e.slice(0,i),n,o+u,r,s,a),Ne(t,e.slice(i),n,o,r+i,s,a)}function lc(t,e,n,o,r){let{out:s,phase:a}=t,i=a.frame(e);o.absent?i="eyesClosed":i!=="eyesClosed"&&(a.reduced||o.frozen!==null)&&(i="idle0");let u=o.pose==="relaxed"&&(i==="idle0"||i==="idle1"),f=a.facingLeft(e),c=u?Hs(i,f):0,{map:h,dy:w}=u?{map:oc,dy:0}:lo(i),g=Math.round(r.x*_),k=Math.round(r.y*_)+w,m=o.ghost?Gi:255,{colours:C,accessory:b}=Vs(t.looks.get(n)),R=t.marks.exclaim.get(e),D=Pi(C,o.ghost,a.reduced&&R!==void 0?R[0]:C.outline);fo(s,h,D,g,k,f,m,io,c);for(let[H,P]of vs[b]){let te=ao(i,H);te!==null&&Ne(s,[P],D,g+(H<io?c:0),k+te,f,m)}u&&Ne(s,rc,D,g+sc,k+ac,f,m),o.frozen!==null&&o.frozen!=="PAUSED"&&fo(s,h,()=>Ge.ice[0],g,k,f,Wi,io,c);let X=[],se=zs(t,e);se!==null&&X.push(se),o.frozen!==null&&X.push(je(o.frozen==="PAUSED"?"paused":"ice")),o.slowedUntil!==null&&t.scene.at.height<o.slowedUntil&&X.push(je("snail")),o.absent&&X.push(je("zzz")),o.rules&&X.push(je("rules")),o.credit&&X.push(je("credit"));for(let H of t.marks.pops.get(e)??[])X.push(je(H));a.reduced&&o.pose==="sit"&&t.marks.published.has(e)&&X.push(je("keyboard")),Bs(s,X,g+_/2-Math.floor(tc(X.length)/2),k-dt,m)}function ic(t,e){if(!Number.isSafeInteger(t)||t<=0)return null;let n=Ms[t];return n!==void 0?n===null?null:{map:n,colour:ho([e.highlight,e.body])}:{map:Zs(t),colour:po}}function cc(t,e,n,o,r){let{out:s,phase:a}=t,i=a.reduced?"idle0":a.frame(e),u=o.pose==="relaxed"&&(i==="idle0"||i==="idle1"),f=a.facingLeft(e),c=u?Hs(i,f):0,h=u?0:lo(i).dy,w=Math.round(r.x*_)+Ls,g=Math.round(r.y*_)+Ji+h,{colours:k}=Vs(t.looks.get(o.owner)),m=0,C=0;for(let oe of t.scene.claims.values())oe.seat===n&&(m++,oe.stale&&C++);let b=m>0&&C===m?$i:255,R=t.marks.exclaim.get(e),D=a.reduced&&R!==void 0?R[0]:k.outline,X=Xe(k.highlight,ke.eyeWhite,.35);fo(s,Os,oe=>oe==="o"?D:oe==="b"?k.highlight:oe==="h"?X:oe==="c"?ke.cheek:oe==="k"?ke.pupil:null,w,g,f,b,nc,c);let H=ic(o.variant,k);H!==null&&Ne(s,H.map,H.colour,w+c+Ls-Math.floor(H.map[0].length/2),g-H.map.length,!1,b);let P=[],te=zs(t,e);te!==null&&P.push(te),o.ssCode!==null&&P.push(je("health"));for(let oe of t.marks.pops.get(e)??[])P.push(je(oe));a.reduced&&o.pose==="sit"&&t.marks.published.has(e)&&P.push(je("keyboard")),Bs(s,P,w+Yi+It,g,b)}function kt(t,e){if(!Number.isSafeInteger(e)||e<0||e>=t.desks.length)return!1;let n=t.desks[e];return n.kind==="big_table"||n.cell!==null&&n.slot!==null}function mn(t,e){let n=Le(t,e).desk[0];return{x:n.x*_,y:n.y*_}}function js(t){return Object.freeze(t.map((e,n)=>[...e].map((o,r)=>{if(o===".")return".";let s=(a,i)=>t[i]?.[a]??".";return s(r-1,n)==="."||s(r+1,n)==="."||s(r,n-1)==="."||s(r,n+1)==="."?o:"."}).join("")))}var uc=js(Ae.cabinet),dc=js(Ae.parcel),co=3;function fc(t){return t.localOnly?{map:Ae.lockbox,icon:"lockbox"}:t.residence==="INCOMING"?{map:Ae.cart,icon:"cart"}:t.residence==="OFF_DISK"||t.residence==="PARKED"?{map:dc,icon:"parcel"}:{map:Ae.parcel,icon:"parcel"}}function Ks(t,e,n,o){let{w:r,h:s}=et(e),a=St(r*_,s*_),i=new Set;for(let m of t.bangs.values())i.add(q(m.on));let u={out:a,scene:t,looks:n,phase:o,marks:ec(t.beat),bangOn:i},f=o.reduced;for(let m of e.desks){if(m.kind==="big_table"||m.kind==="shelf"||m.cell===null||o.screen(m.ordinal)!=="published")continue;let C=mn(e,m.ordinal);Ne(a,Ve.monitor,b=>b==="l"?Re.screenPublished:null,C.x+uo,C.y+Us,!1,255)}let c=new Map,h=(m,C)=>{let b=mn(e,m);return{x:b.x+(m===Fe?4:1)+C*(dt+It),y:b.y+(m===Fe?4:-3)}};for(let[,m]of[...t.boxes].sort(([C],[b])=>C<b?-1:C>b?1:0)){if(!kt(e,m.desk))continue;let C=c.get(m.desk)??0;if(c.set(m.desk,C+1),C>=co)continue;let{map:b,icon:R}=fc(m),D=h(m.desk,C);Ne(a,b,De(R),D.x,D.y,!1,255)}for(let[m,C]of c){if(C<=co)continue;let b=h(m,co);Ne(a,Ae.more,De("more"),b.x,b.y,!1,255)}for(let[m,C]of[...t.desks].sort(([b],[R])=>b-R)){if(C.more<=0||!kt(e,m))continue;let b=Le(e,m).chair,R=m===Fe?{x:20*_+4,y:_+2}:{x:(b.x+2)*_+4,y:(b.y+1)*_+4};Ne(a,Ae.more,De("more"),R.x,R.y,!1,255)}let w=m=>m.at==="visitor"&&m.tile>=nr,g=[];for(let[m,C]of t.characters){if(w(C.place))continue;let b=q({peer:m}),R=o.tile(b);g.push({key:b,foot:Math.round(R.y*_)+_-1,draw:()=>lc(u,b,m,C,R)})}for(let[m,C]of t.pets){if(!C.live||w(C.place))continue;let b=q({seat:m}),R=o.tile(b);g.push({key:b,foot:Math.round(R.y*_)+_-1,draw:()=>cc(u,b,m,C,R)})}g.sort((m,C)=>m.foot-C.foot||(m.key<C.key?-1:m.key>C.key?1:0));for(let m of g)m.draw();let k=(m,C)=>{let b=mn(e,m);C.forEach((R,D)=>{let X=D===0?0:uo+Ui+(D-1)*(dt+It);Ne(a,Ae[R],De(R),b.x+X,b.y-dt,!1,255)})};for(let m of t.beat)if(m.kind==="publish"){if(kt(e,m.target)){let C=[f?"star":"sparkle"];m.state==="closed"&&C.push("flag"),m.checks==="pass"&&C.push("tick"),m.others.length>Ts&&C.push("more"),k(m.target,C)}for(let C of m.others.slice(0,Ts)){if(!kt(e,C))continue;let b=mn(e,C);f?Ne(a,Qi,po,b.x+3,b.y-5,!1,255):Ne(a,Ae.plane,De("plane"),b.x,b.y-dt,!1,255)}}else if(m.kind==="save")for(let C of m.desks)kt(e,C)&&k(C,[f?"stamp":"confetti"]);return t.branchMovedAt!==null&&t.at.height-t.branchMovedAt<br&&Ne(a,Ae.sign,De("sign"),(ge.x+1)*_+4,ge.y*_+4,!1,255),t.badge!=="none"&&Ne(a,t.badge==="full"?Ae.cabinet:uc,De("cabinet"),20*_+4,4,!1,255),a}var hc=new Intl.Segmenter("en",{granularity:"grapheme"}),pc=/[\\u{3041}-\\u{309F}\\u{30A0}-\\u{30FF}\\u{31F0}-\\u{31FF}\\u{FF66}-\\u{FF9F}\\u{1B000}-\\u{1B16F}]/u,mc=new RegExp("^\\\\p{Script=Hangul}","u"),gc=new RegExp("^\\\\p{Script=Han}","u"),bc=/^[\\u{1100}-\\u{115F}\\u{2E80}-\\u{303E}\\u{3041}-\\u{33FF}\\u{3400}-\\u{4DBF}\\u{4E00}-\\u{9FFF}\\u{A000}-\\u{A4CF}\\u{A960}-\\u{A97F}\\u{AC00}-\\u{D7A3}\\u{F900}-\\u{FAFF}\\u{FE30}-\\u{FE4F}\\u{FF00}-\\u{FF60}\\u{FFE0}-\\u{FFE6}\\u{1F300}-\\u{1F64F}\\u{1F900}-\\u{1F9FF}\\u{20000}-\\u{2FFFD}\\u{30000}-\\u{3FFFD}]/u,_c="…",wc=42/16,Ws=t=>Array.from(hc.segment(t),e=>e.segment),qs=t=>bc.test(t)?wc:1,bn=t=>/^\\s+$/u.test(t),Ac=t=>Number.isFinite(t)&&t>0?t:1;function yc(t,e){let n=Ws(t),o;if(pc.test(t))o=500+n.length*1e3/4;else{let s=0,a=0,i=0;for(let u of n)mc.test(u)?a++:gc.test(u)?i++:s++;o=500+s*1e3/20+a*1e3/12+i*1e3/9}let r=Math.min(6e3,Math.max(1500,o));return Math.max(1e3,r/Ac(e))}function Gs(t,e,n){let o=e,r=0;for(;o<t.length&&r+qs(t[o])<=n;)r+=qs(t[o++]);return{end:o,width:r}}var $s=(t,e)=>{let n=e;for(;n<t.length&&bn(t[n]);)n++;return n},gn=(t,e,n)=>{let o=n;for(;o>e&&bn(t[o-1]);)o--;return o};function kc(t){let e=Ws(t),n=[],o=$s(e,0);for(;o<e.length&&n.length<2;){let{end:r}=Gs(e,o,42);if(r>=gn(e,o,e.length))return n.push(e.slice(o,gn(e,o,e.length)).join("")),n;if(n.length===1){let{end:a}=Gs(e,o,41);return n.push(e.slice(o,gn(e,o,a)).join("")+_c),n}let s=r;if(!bn(e[r])){let a=r-1;for(;a>o&&!bn(e[a]);)a--;a>o&&(s=a)}n.push(e.slice(o,gn(e,o,s)).join("")),o=$s(e,s)}return n}var _n=class{rooms=new Map;seq=0;show(e,n,o,r,s){this.prune(r);let a=this.rooms.get(n);for(a===void 0&&(a=new Map,this.rooms.set(n,a)),a.delete(e);a.size>=3;){let i=null;for(let u of a.values())(i===null||u.shownMs<i.shownMs||u.shownMs===i.shownMs&&u.seq<i.seq)&&(i=u);a.delete(i.actor)}a.set(e,{actor:e,room:n,lines:kc(o),shownMs:r,untilMs:r+yc(o,s),seq:this.seq++})}active(e){this.prune(e);let n=[];for(let o of this.rooms.values())n.push(...o.values());return n.sort((o,r)=>o.seq-r.seq),n.map(o=>({actor:o.actor,lines:[...o.lines],untilMs:o.untilMs}))}prune(e){for(let[n,o]of this.rooms){for(let[r,s]of o)s.untilMs<=e&&o.delete(r);o.size===0&&this.rooms.delete(n)}}};var Ic=83.33333333333333;function Xs(t,e,n,o){let r=null,s=!1,a=null,i=Number.NEGATIVE_INFINITY,u=!1,f=0,c=()=>{r===null&&(r=t.raf(h))},h=w=>{r=null;let g=e(w),k=u||g!==a;k&&w-i>=Ic&&(u=!1,o(w),f++,i=w,a=g,k=!1),(k||!n(w))&&!s&&c()};return{wake(){s=!1,u=!0,c()},stop(){s=!0,r!==null&&t.cancel(r),r=null},draws:()=>f}}var Sc=[0,1,0,-1],Ec=[-1,0,1,0],Ys=4,mo=class{items=[];seq=0;get size(){return this.items.length}push(e,n,o){let r={s:e,f:n,h:o,seq:this.seq++},s=this.items;s.push(r);let a=s.length-1;for(;a>0;){let i=a-1>>1;if(!this.less(s[a],s[i]))break;[s[a],s[i]]=[s[i],s[a]],a=i}}pop(){let e=this.items,n=e[0],o=e.pop();if(e.length>0){e[0]=o;let r=0;for(;;){let s=2*r+1,a=s+1,i=r;if(s<e.length&&this.less(e[s],e[i])&&(i=s),a<e.length&&this.less(e[a],e[i])&&(i=a),i===r)break;[e[r],e[i]]=[e[i],e[r]],r=i}}return n.s}less(e,n){return e.f!==n.f?e.f<n.f:e.h!==n.h?e.h<n.h:e.seq<n.seq}};function Js(t,e,n,o){let{w:r,h:s}=o,a=(b,R)=>Number.isSafeInteger(b)&&Number.isSafeInteger(R)&&b>=0&&R>=0&&b<r&&R<s;if(!a(t.x,t.y)||!a(e.x,e.y)||n(e))return null;if(t.x===e.x&&t.y===e.y)return[{x:t.x,y:t.y}];let i=r*s*5,u=new Float64Array(i).fill(Number.POSITIVE_INFINITY),f=new Int32Array(i).fill(-1),c=new Uint8Array(i),h=new Int8Array(r*s),w=(b,R)=>{let D=R*r+b;return h[D]===0&&(h[D]=n({x:b,y:R})?2:1),h[D]===1},g=(b,R)=>Math.abs(e.x-b)+Math.abs(e.y-R),k=(b,R,D)=>(R*r+b)*5+D,m=new mo,C=k(t.x,t.y,Ys);for(u[C]=0,m.push(C,g(t.x,t.y),g(t.x,t.y));m.size>0;){let b=m.pop();if(c[b]===1)continue;c[b]=1;let R=b%5,D=(b-R)/5,X=D%r,se=(D-X)/r;if(X===e.x&&se===e.y){let H=[];for(let P=b;P!==-1;P=f[P]){let te=(P-P%5)/5;H.push({x:te%r,y:(te-te%r)/r})}return H.reverse()}for(let H=0;H<4;H++){let P=X+Sc[H],te=se+Ec[H];if(!a(P,te)||!w(P,te))continue;let oe=k(P,te,H);if(c[oe]===1)continue;let Ee=u[b]+1+(R!==Ys&&R!==H?1:0);if(Ee<u[oe]){u[oe]=Ee,f[oe]=b;let he=g(P,te);m.push(oe,Ee+he,he)}}}return null}var wn=class{constructor(e){this.max=e}entries=new Map;get(e,n,o,r){let s=`${e}|${n.x},${n.y}|${o.x},${o.y}`,a;if(this.entries.has(s))a=this.entries.get(s),this.entries.delete(s);else{let i=r();for(a=i===null?null:i.map(u=>({x:u.x,y:u.y}));this.entries.size>=this.max&&this.entries.size>0;)this.entries.delete(this.entries.keys().next().value)}return this.entries.set(s,a),a===null?null:a.map(i=>({x:i.x,y:i.y}))}};function Qs(t,e){return t===null||e>=4&&t.length-1>12}function ea(t,e){return Number.isFinite(t)&&Number.isFinite(e)&&t>0&&e>0?Math.max(2,Math.floor(t/e)):2}function Rc(t){return Number.isFinite(t)?Math.min(8,Math.max(2,Math.round(t))):Number.isNaN(t)?2:t>0?8:2}function go(t){return Math.max(1,t-1)}var An=class{constructor(e){this.worldW=e}zoom=2;coarseView=!1;get z(){return this.zoom}get coarse(){return this.coarseView}open(e){this.zoom=ea(e,this.worldW)}resize(e){this.zoom=ea(e,this.worldW)}userZoom(e){e>0&&this.zoom>=8||(this.zoom=Rc(this.zoom+e))}officeGrew(){}toggleCoarse(){this.coarseView=!this.coarseView}},yn=class{last=null;scrolled(e){this.last=e}follow(e){return this.last===null||e-this.last>=3e4}};var ta=Object.freeze(["squash","rise","peak","land"]),vc=100,na=600,Oc=900,Mc=512,Cc=600,Et=48,ft=32,Rt=4,oa=2,ra=8,xc=11,sa=9,Lc=2,Tc="(prefers-color-scheme: dark)";function aa(t){return`#${t.map(e=>e.toString(16).padStart(2,"0")).join("")}`}function ht(t,e,n,o,r,s){for(let a=Math.max(0,n);a<Math.min(t.h,n+r);a++)for(let i=Math.max(0,e);i<Math.min(t.w,e+o);i++){let u=(a*t.w+i)*4;t.data[u]=s[0],t.data[u+1]=s[1],t.data[u+2]=s[2],t.data[u+3]=255}}function bo(t,e,n,o,r,s){ht(t,e,n,o,1,s),ht(t,e,n+r-1,o,1,s),ht(t,e,n,1,r,s),ht(t,e+o-1,n,1,r,s)}function _o(t,e){t.width!==e.w&&(t.width=e.w),t.height!==e.h&&(t.height=e.h);let n=t.getContext("2d");if(n===null)return;let o=n.createImageData(e.w,e.h);o.data.set(e.data),n.putImageData(o,0,0)}function la(t,e,n,o){let{t:r}=o,s=new An(Kt*_),a=new yn,i=new wn(Mc),u=new _n,f=new Map,c=document.createElement("canvas"),h=document.createElement("canvas"),w=window.matchMedia(Tc),g=!1,k=null,m=null,C=!0,b=null,R="",D=1,X=null,se=null,H=new rn,P=new Map,te=()=>Number.isFinite(window.devicePixelRatio)&&window.devicePixelRatio>0?window.devicePixelRatio:1,oe=()=>o.reduced()||o.paused(),Ee=(p,S)=>p.path!==null&&S<p.t0+p.dur,he=(p,S)=>{if(p.path===null||!Ee(p,S)||p.path.length<2)return p.to;let v=Math.max(0,Math.min(1,(S-p.t0)/p.dur))*(p.path.length-1),N=Math.min(p.path.length-2,Math.floor(v)),x=p.path[N],T=p.path[N+1],K=v-N;return{x:x.x+(T.x-x.x)*K,y:x.y+(T.y-x.y)*K}},Be=(p,S)=>{if(Ee(p,S))return ta[Math.floor(Math.max(0,S-p.t0)/vc)%ta.length];if(oe())return"idle0";let v=p.pose==="relaxed"?Oc:na;return Math.floor(Math.max(0,S+p.phase)/v)%2===0?"idle0":"idle1"},Ze=(p,S)=>{let v=new Map,N=0;for(let[x,T]of p.characters)v.set(q({peer:x}),{to:Pt(T.place,S,p),pose:T.pose,seed:N++,peer:x});for(let[x,T]of p.pets)T.live&&v.set(q({seat:x}),{to:Pt(T.place,S,p),pose:T.pose,seed:N++,peer:null});return v},ee=(p,S)=>{let v=k?.layout;if(m=p,C=S.live,b=S.overlay,v===void 0)return;let N=performance.now(),x=Number.isFinite(S.speed)&&S.speed>0?S.speed:1;D=x;let T=S.animate&&!oe(),K=Ze(p,v),Q=et(v);for(let B of[...P.keys()])K.has(B)||P.delete(B);for(let[B,$]of K){let z=P.get(B),ie=$.seed%2===0?0:na;if(z===void 0){let Pe=$.peer!==null&&T?{x:ge.x,y:ge.y}:null;P.set(B,{to:$.to,path:null,t0:N,dur:0,left:!1,phase:ie,pose:$.pose,peer:$.peer}),Pe!==null&&Ce(P.get(B),Pe,$.to,v,Q,x,N);continue}if(z.pose=$.pose,z.to.x===$.to.x&&z.to.y===$.to.y)continue;let xe=he(z,N);z.to=$.to,z.path=null,T&&Ce(z,{x:Math.round(xe.x),y:Math.round(xe.y)},$.to,v,Q,x,N)}if(S.animate&&!o.paused()&&k!==null)for(let B of p.beat)B.kind==="request_open"&&B.note!==null?u.show(q(B.from),k.id,B.note,N,x):B.kind==="answer"&&B.note!==null?u.show(q(B.holder),k.id,B.note,N,x):B.kind==="note"&&u.show(q(B.actor),k.id,B.text,N,x);Y.wake()},Ce=(p,S,v,N,x,T,K)=>{let Q=i.get(N.version,S,v,()=>Js(S,v,B=>gt(N,B),x));Qs(Q,T)||Q===null||Q.length<2||(p.path=Q,p.t0=K,p.dur=Math.min((Q.length-1)/vr*1e3,Or)/T,p.left=v.x<S.x)},ne=(p,S)=>{let v=w.matches,N=`${v?1:0}|${S}|${p}`,x=f.get(N);if(x!==void 0)return x;f.size>=Cc&&f.clear();let T=document.createElement("canvas"),K=T.getContext("2d"),Q=`${Math.round(S)}px system-ui, sans-serif`,B=1;K!==null&&(K.font=Q,B=Math.max(1,Math.ceil(K.measureText(p).width)));let $=Math.round(Lc*te());T.width=B+2*$,T.height=Math.ceil(S*1.3)+2*$;let z=T.getContext("2d");return z!==null&&(z.fillStyle=aa(v?Re.wall:ke.eyeWhite),z.fillRect(0,0,T.width,T.height),z.font=Q,z.textBaseline="top",z.fillStyle=aa(v?ke.eyeWhite:ke.pupil),z.fillText(p,$,$)),f.set(N,T),T},le=(p,S,v,N,x)=>{let T=ne(S,v);p.drawImage(T,Math.round(N-T.width/2),Math.round(x-T.height))},F=(p,S,v,N)=>{let x=S*N,T=v*N;p.width!==x&&(p.width=x),p.height!==T&&(p.height=T);let K=te();p.style.width=`${x/K}px`,p.style.height=`${T/K}px`},pe=p=>{let S=m,v=new Set;for(let x of S.beat)x.kind==="publish"&&v.add(x.target);let N=k.layout;return{reduced:o.reduced(),frame:x=>{let T=P.get(x);return T===void 0?"idle0":Be(T,p)},tile:x=>{let T=P.get(x);return T===void 0?{x:ge.x,y:ge.y}:he(T,p)},facingLeft:x=>P.get(x)?.left??!1,screen:x=>v.has(x)&&Le(N,x).desk.length>0?"published":"idle"}},ve=(p,S)=>{let v=rs(b,!C);if(v===null)return null;let N=v.you!==null&&m.characters.has(v.you)?S.tile(q({peer:v.you})):null;return N!==null&&(Ie(p,Ae.you,De("you"),Math.round(N.x*_)+4,Math.round(N.y*_)-2*_),v.parcels>0&&Ie(p,Ae.parcel,De("parcel"),Math.round(N.x*_)+_,Math.round(N.y*_)+4)),v.cart>0&&Ie(p,Ae.cart,De("cart"),(ge.x+1)*_,(ge.y+1)*_),v.boxes>0&&Ie(p,Ae.parcel,De("parcel"),(ge.x+1)*_+9,(ge.y+1)*_),{you:N,parcels:v.parcels,cart:v.cart,boxes:v.boxes}},y=p=>{let S=t.getContext("2d");if(S===null)return;if(k===null||m===null){S.clearRect(0,0,t.width,t.height);return}let v=k.layout,N=m,x=et(v),T=x.w*_,K=x.h*_,Q=s.z;F(t,T,K,Q);let B=as(v,N,{live:C,coarse:s.coarse}),$=`${v.version}|${B.dashedFrom}|${[...B.dimmed].join(",")}|${B.coarse}|${[...B.lockboxDesks].join(",")}`;($!==R||c.width!==T||c.height!==K)&&(_o(c,Fs(v,B)),R=$);let z=pe(p),ie=Ks(N,v,k.looks,z),xe=ve(ie,z);_o(h,ie),S.imageSmoothingEnabled=!1,S.clearRect(0,0,t.width,t.height),S.drawImage(c,0,0,T*Q,K*Q),S.drawImage(h,0,0,T*Q,K*Q),G(S,N,v,z,Q,p,xe)},G=(p,S,v,N,x,T,K)=>{let Q=te(),B=xc*Q,$=sa*Q,z=W=>W*x,ie=k.layoutVM;if(!s.coarse){for(let W of ie.zones)for(let me of W.cells){let fe=mt(me);le(p,W.sign,$,z((fe.x+3)*_),z(fe.y*_+12))}for(let W of ie.desks){if(W.kind==="big_table"||W.cell===null||W.slot===null||W.ordinal>=v.desks.length)continue;let me=Le(v,W.ordinal).desk[0],fe=W.kind==="shelf"?r("UI_VIZ_SHELF_DESK",{zone:ie.zones[W.zone??-1]?.sign??"?"}):W.plaque;fe!==null&&le(p,fe,$,z(me.x*_+_),z(me.y*_+_+6))}}for(let[W,me]of S.desks){if(me.more<=0||W>=v.desks.length)continue;let fe=Le(v,W).chair,Ue=W===Fe?{x:20*_+4,y:_+2}:{x:(fe.x+2)*_+4,y:(fe.y+1)*_+4};le(p,r("UI_VIZ_MORE",{n:me.more}),$,z(Ue.x+4),z(Ue.y))}let xe=new Map;for(let W of S.boxes.values())xe.set(W.desk,(xe.get(W.desk)??0)+1);for(let[W,me]of xe){if(me<=3||W>=v.desks.length)continue;let fe=Le(v,W).desk[0],Ue=fe.x*_+(W===Fe?4:1)+3*9,He=fe.y*_+(W===Fe?4:-3);le(p,r("UI_VIZ_MORE",{n:me-3}),$,z(Ue+4),z(He))}for(let W of S.beat)W.kind==="publish"&&W.target===Fe&&le(p,r("UI_VIZ_BIG_TABLE",{n:W.n}),$,z(19*_),z(_));let Pe=o.highlighted();for(let[W,me]of S.characters){if(me.place.at==="visitor"&&me.place.tile>=4)continue;let fe=N.tile(q({peer:W})),Ue=z(fe.x*_+_/2);if(le(p,k.names.get(W)??W,B,Ue,z(fe.y*_-9)),W===Pe){let He=Yn(r,Mt(S,{peer:W},v));He!==null&&le(p,He,$,Ue,z(fe.y*_+_)+$*1.6)}}K!==null&&(K.you!==null&&(le(p,r("UI_VIZ_YOU"),B,z(K.you.x*_+_/2),z(K.you.y*_-2*_-1)),K.parcels>1&&le(p,r("UI_VIZ_MORE",{n:K.parcels}),$,z(K.you.x*_+_+12),z(K.you.y*_+4))),K.cart>1&&le(p,r("UI_VIZ_MORE",{n:K.cart}),$,z((ge.x+1)*_+4),z((ge.y+1)*_)),K.boxes>1&&le(p,r("UI_VIZ_MORE",{n:K.boxes}),$,z((ge.x+1)*_+13),z((ge.y+1)*_)));for(let W of u.active(T)){let me=P.get(W.actor);if(me===void 0)continue;let fe=he(me,T);W.lines.forEach((Ue,He)=>{le(p,Ue,B,z(fe.x*_+_/2),z(fe.y*_-9)-B*1.4*(W.lines.length-He))})}},Y=Xs({raf:p=>requestAnimationFrame(p),cancel:p=>cancelAnimationFrame(p)},p=>{let S=[];for(let[v,N]of P){let x=he(N,p);S.push(`${v}:${Be(N,p)}:${Math.round(x.x*_)}:${Math.round(x.y*_)}`)}return S.push(String(u.active(p).length)),S.join("|")},p=>{if(m===null||k===null||P.size===0)return u.active(p).length===0;if(!oe())return!1;for(let S of P.values())if(Ee(S,p))return!1;return u.active(p).length===0},y);t.addEventListener("click",p=>{if(k===null||m===null)return;let S=s.z,v=te(),N=p.offsetX*v/S,x=p.offsetY*v/S,T={x:Math.floor(N/_),y:Math.floor(x/_)},K=performance.now();for(let[Q]of m.characters){let B=P.get(q({peer:Q}));if(B===void 0)continue;let $=he(B,K);if(Math.round($.x)===T.x&&Math.round($.y)===T.y)return o.person(Q)}for(let[Q,B]of m.pets){let $=P.get(q({seat:Q}));if($===void 0||!B.live)continue;let z=he($,K);if(Math.round(z.x)===T.x&&Math.round(z.y)===T.y)return o.person(B.owner)}for(let Q of k.layout.desks)if(!(Q.kind!=="big_table"&&(Q.cell===null||Q.slot===null))&&Le(k.layout,Q.ordinal).desk.some(B=>B.x===T.x&&B.y===T.y))return o.desk(Q.ordinal)}),n.addEventListener("scroll",()=>{X!==null&&Math.abs(n.scrollTop-X.top)<1&&Math.abs(n.scrollLeft-X.left)<1||(X=null,ye(),a.scrolled(performance.now()),H.userScrolled())});let ae=(p,S)=>{n.scrollTop=p,n.scrollLeft=S,X={top:n.scrollTop,left:n.scrollLeft}},ye=()=>{se!==null&&cancelAnimationFrame(se),se=null},be=p=>{ye();let{top:S,left:v}=p;if(p.motion==="jump"||p.ms<=0)return ae(S,v);let N=performance.now(),x=n.scrollTop,T=n.scrollLeft,K=Q=>{let B=Math.min(1,Math.max(0,(Q-N)/p.ms)),$=B*(2-B);ae(x+(S-x)*$,T+(v-T)*$),se=B<1?requestAnimationFrame(K):null};se=requestAnimationFrame(K)},ue=p=>{let S=o.followed(),v=k===null?null:m,N=k?.layout??null,x=N===null?{w:0,h:0}:et(N);S!==null&&v!==null&&N!==null&&F(t,x.w*_,x.h*_,s.z);let T=H.step({cause:p,peer:S,s:v,office:x,zoom:s,dpr:te(),view:{top:n.scrollTop,left:n.scrollLeft,w:n.clientWidth,h:n.clientHeight},paused:o.paused(),reduced:o.reduced(),speed:D,tileOf:K=>Pt("peer"in K?v.characters.get(K.peer).place:v.pets.get(K.seat).place,N,v)});T!==null&&be(T)},j=[];e.addEventListener("click",p=>{let S=ft*go(s.z)/te(),v=Math.floor(p.offsetY/S),N=j[v];N!==void 0&&o.selectRoom(N.id)});let _e=(p,S,v)=>{j=p;let N=go(s.z),x=St(Et,Math.max(1,ft*p.length)),T=Xe(Re.wall,ke.eyeWhite,.45);p.forEach((ie,xe)=>{let Pe=xe*ft,W=ie.scene===null?{grey:ie.down||ie.noBoard||ie.gone,dots:[]}:os(ie.scene,ie.looks,ie.homeOrder,{down:ie.down,noBoard:ie.noBoard,gone:ie.gone});ht(x,0,Pe,Et,ft,W.grey?Xe(Re.wall,ke.eyeWhite,.15):Re.floorA),W.dots.forEach((fe,Ue)=>{let He=Ue%ra*(Rt+oa)+1,Je=Pe+16+Math.floor(Ue/ra)*(Rt+oa),ot=fe.hue===null?T:Dt.bodies[fe.hue]??T;fe.hollow?bo(x,He,Je,Rt,Rt,ot):ht(x,He,Je,Rt,Rt,ot)});let me=Ct(ie.overlay);me!==null&&ht(x,Et-6,Pe+2,4,4,me.down?T:me.unreadable?Ge.health[0]:Ge.tick[0]),ie.id===S&&bo(x,0,Pe,Et,ft,Re.accent),ie.id===v&&bo(x,1,Pe+1,Et-2,ft-2,ke.eyeWhite)});let K=Et*N,Q=x.h*N,B=document.createElement("canvas");_o(B,x),F(e,x.w,x.h,N);let $=e.getContext("2d");if($===null)return;$.imageSmoothingEnabled=!1,$.clearRect(0,0,K,Q),$.drawImage(B,0,0,K,Q);let z=sa*te();p.forEach((ie,xe)=>{let Pe=ne(ie.label,z);$.drawImage(Pe,2*N,xe*ft*N+2*N)})};return w.addEventListener("change",()=>{f.clear(),Y.wake()}),{room(p){k=p,R="",P.clear(),ye(),H.reset(),!g&&p!==null&&(g=!0,s.open(n.clientWidth*te())),Y.wake()},show:ee,toggleCoarse(){return s.toggleCoarse(),R="",Y.wake(),s.coarse},zoomBy(p){s.userZoom(p),Y.wake()},resize(){s.resize(n.clientWidth*te()),Y.wake()},motion(){if(oe()){let p=performance.now();for(let S of P.values())Ee(S,p)&&(S.path=null)}Y.wake()},map:_e,follow(p){if(o.paused()||k===null||p>=k.layout.desks.length||!a.follow(performance.now()))return;let S=k.layout.desks[p];if(S.kind!=="big_table"&&(S.cell===null||S.slot===null))return;let v=Le(k.layout,p).desk[0].y*_*s.z/te();v>=n.scrollTop&&v<=n.scrollTop+n.clientHeight-_||ae(Math.max(0,v-n.clientHeight/2),n.scrollLeft)},camera:ue,relabel(){Y.wake()}}}var pt=8,Nc=2,Dc=6,Pc=Object.freeze({publish:null,conflict:"bang",request:"speech",save:"star",door:"door",freeze:"snowflake"});function ia(t){switch(t.kind){case"publish":return{h:t.height,glyph:"publish"};case"conflict":return{h:t.height,glyph:"conflict"};case"request_open":return{h:t.height,glyph:"request"};case"save":return{h:t.height,glyph:"save"};case"person_enter":case"person_respawn":case"person_exit":return{h:t.height,glyph:"door"};case"person_freeze":return{h:t.height,glyph:"freeze"};default:return null}}function Vc(t,e,n){let o=Ge.tick[0];for(let r=Math.max(0,n);r<Math.min(t.h,n+Dc);r++)for(let s=Math.max(0,e);s<Math.min(t.w,e+Nc);s++){let a=(r*t.w+s)*4;t.data[a]=o[0],t.data[a+1]=o[1],t.data[a+2]=o[2],t.data[a+3]=255}}function ca(t,e){let{t:n}=e,o={h0:0,h1:0,at:0,live:!0,playing:!1,speed:1,stale:!1,canEarlier:!1,ticks:[],caught:[]},r="",s=de(A.control,t,()=>e.play(!o.playing)),a=Z("div",A.track,t),i=Z("canvas",A.ticks,a);i.classList.add(A.pixel);let u=Z("input",A.slider,a);u.type="range",u.step=String(1);let f=Z("span",A.position,t),c=Z("select",A.control,t);for(let b of Wt){let R=Z("option",null,c);R.value=String(b),R.textContent=`${b}×`}c.value=String(1);let h=de(A.livePill,t,()=>e.live()),w=de(A.control,t,()=>e.earlier());u.addEventListener("input",()=>e.seek(Number(u.value))),u.addEventListener("keydown",b=>{let R=en(b.key,!1,Qt(b));if(R==="page_back"||R==="page_fwd"){b.preventDefault();let D=tn(R,o.live&&o.at===o.h1);D!==null&&e.seek(Math.min(o.h1,Math.max(o.h0,o.at+D)))}}),c.addEventListener("change",()=>e.speed(Number(c.value))),i.addEventListener("pointermove",b=>{let R=g(b.offsetX);if(R===null){i.title="";return}let D=e.describe(R);i.title=D===null?`#${R}`:`#${R} · ${D}`});let g=b=>{let R=null;for(let D of o.ticks){let X=Math.abs(k(D.h)+pt/2-b);X<=pt/2&&(R===null||X<R.d)&&(R={h:D.h,d:X})}return R===null?null:R.h},k=b=>{let R=Math.max(pt,i.width-pt),D=Math.max(1,o.h1-o.h0);return Math.round((b-o.h0)/D*R)},m=()=>{let b=Math.max(pt,Math.floor(a.clientWidth)),R=`${b}:${o.h0}:${o.h1}:${o.ticks.length}:${o.caught.length}`;if(R===r)return;r=R,i.width=b,i.height=pt;let D=St(b,pt);for(let H of o.ticks){let P=Pc[H.glyph];P===null?Vc(D,k(H.h)+3,1):Ie(D,Ae[P],De(P),k(H.h),0)}for(let H of o.caught)Ie(D,Ae.caught_up,De("caught_up"),k(H),0);let X=i.getContext("2d");if(X===null)return;let se=X.createImageData(D.w,D.h);se.data.set(D.data),X.putImageData(se,0,0)},C=()=>{s.textContent=n(o.playing?"UI_VIZ_CTRL_PAUSE":"UI_VIZ_CTRL_PLAY"),u.setAttribute("aria-label",n("UI_VIZ_CTRL_POSITION")),c.setAttribute("aria-label",n("UI_VIZ_CTRL_SPEED")),h.textContent=n("UI_VIZ_CTRL_LIVE"),w.textContent=n("UI_VIZ_CTRL_LOAD_EARLIER")};return{update(b){let R=b.ticks!==o.ticks||b.caught!==o.caught||b.h0!==o.h0||b.h1!==o.h1;o=b,R&&(r=""),u.min=String(b.h0),u.max=String(b.h1),u.value=String(b.at),u.setAttribute("aria-valuetext",`#${b.at}`),f.textContent=`#${b.at}`,c.value=String(b.speed),Te(s,b.playing);let D=Dr(b);Te(h,D.pressed),h.classList.toggle(A.liveOn,D.on),h.classList.toggle(A.liveOff,D.off),w.disabled=!b.canEarlier,C(),m()},relabel:C}}var da="UI_VIZ_CTRL_LANGUAGE",Uc=6e4,Zc=Object.freeze({booting:null,live:null,reconnecting:"UI_VIZ_RECONNECTING",stopped:"UI_VIZ_STOPPED",link_reused:"UI_VIZ_LINK_REUSED",link_expired:"UI_VIZ_LINK_EXPIRED",need_link:"UI_VIZ_NEED_LINK"});function Fc(){try{let e=localStorage.getItem(da),n=qe.find(o=>o===e);if(n!==void 0)return n}catch{}let t=typeof navigator=="object"?navigator.language.toLowerCase():"";return qe.find(e=>t===e.toLowerCase()||t.startsWith(e.slice(0,2).toLowerCase()))??qe[0]}var ua=t=>typeof t=="object"&&t!==null&&!Array.isArray(t);function Bc(t){return ua(t)&&typeof t.room_id=="string"&&typeof t.from=="number"&&typeof t.to=="number"&&ua(t.scene)&&Array.isArray(t.events)&&Array.isArray(t.cards)}function zc(){let t=Qr({hash:location.hash,clear:()=>history.replaceState(null,"","/")}),e=bs(),n=new fn,o=Fc(),r=(l,d={})=>n.render(l,d,o),s=()=>n.has(o),a=document.getElementById("app")??document.body,i=document.documentElement,u=Z("div",A.app,a),f=Z("header",A.top,u),c=Z("div",A.banner,f);c.hidden=!0;let h=Z("span",A.lamp,f);h.hidden=!0,h.setAttribute("role","img");let w=Z("span",A.status,f),g=Z("div",A.status,f);g.setAttribute("role","status");let k=Z("div",A.notice,f),m=Z("div",A.main,u),C=Z("nav",A.map,m),b=Z("canvas",A.pixel,C),R=Z("ul",A.rooms,C);R.classList.add(A.srOnly);let D=Z("section",A.office,m),X=Z("ul",A.people,D);X.classList.add(A.srOnly);let se=Z("div",A.scroll,D),H=Z("canvas",A.pixel,se),P=Z("div",A.caption,D),te=Z("aside",A.log,m),oe=Z("div",A.srOnly,u),Ee=Z("footer",A.rewind,u),he=Z("div",A.controls,u),Be="booting",Ze=null,ee=new Map,Ce=[],ne=null,le=null,F={live:!0,at:0,playing:!1,speed:1},pe=null,ve=null,y=null,G=null,J=new sn((l,d)=>{l===ne&&ue.announce(r(d.code,{name:L()?.names.get(d.peer)??d.peer}))}),L=()=>ne===null?null:ee.get(ne)??null,Y=l=>{let d=L();return d===null?null:At(d.layout,l)},ae=()=>ne===null?null:J.get(ne),ye=()=>e.storage.get().session??"",be=()=>({method:"GET",headers:{"X-Cowork-Session":ye()}}),ue=ps({root:i,canvas:H,people:X,live:oe,controls:he,t:r,onMotion:()=>j.motion(),onPerson:l=>Oo(l),onFollow:l=>ga(l),followed:()=>ae()}),j=la(H,b,se,{t:r,reduced:()=>ue.reduced(),paused:()=>ue.paused(),person:l=>Oo(l),desk:l=>{_e.desk(l),Qe()},selectRoom:l=>vo(l),highlighted:()=>_e.filter().peer,followed:()=>ae()}),_e=_s(te,{t:r,nameOf:l=>K(l),hueOf:l=>{let d=L(),E=d===null?null:T(l);return d===null||E===null?null:d.looks.get(E)?.hue??null},personOf:l=>T(l),deskOfPath:l=>L()?.layoutVM.desks.find(d=>d.path===l)?.ordinal??null,deskNameOf:l=>Y(l),pathOfDesk:l=>{let d=L()?.layoutVM.desks[l];return d===void 0?null:d.path??d.plaque},changed:()=>{Ut(),Qe(),Zt()},version:()=>L()?.textVersion??0,following:()=>ae()!==null,toggleFollow:()=>Sn(),recentre:()=>j.camera("chip")}),p=ca(Ee,{t:r,seek:l=>Vt(l),play:l=>{let d=L();if(d!==null){if(l&&F.live)return Vt(d.tl.h0,!0);Io(l)}},speed:l=>{F.speed=Wt.includes(l)?l:1,$e()},live:()=>Ro(),earlier:()=>{let l=L();l!==null&&l.tl.earlier().then(()=>{l===L()&&j.camera("earlier")})},describe:l=>{let d=L();if(d===null)return null;let E=d.log.at(l),M=E.find(O=>O.code==="UI_VIZ_CARD_PUBLISH")??E[0];return M!==void 0?Q(M):d.caught.includes(l)?r("UI_VIZ_CAUGHT_UP"):null}}),S=Z("select",A.control,he);for(let l of qe){let d=Z("option",null,S);d.value=l,d.textContent=l}S.value=o,S.addEventListener("change",()=>void $(S.value));let v=de(A.control,he,()=>j.zoomBy(-1));v.textContent="−";let N=de(A.control,he,()=>j.zoomBy(1));N.textContent="+";let x=de(A.control,he,()=>Te(x,j.toggleCoarse()));Te(x,!1);function T(l){return"peer"in l?l.peer:L()?.owners.get(l.seat)??null}function K(l){let d=L(),E=T(l);return E===null?"?":d?.names.get(E)??E}function Q(l){let d=cn(l,K,Y);return r(d.code,d.params)}async function B(l){if(!n.asked(l))try{let d=await e.request({r:"strings",lang:l},be());d.status===200&&n.accept(l,d.json)}catch{}}async function $(l){let d=qe.find(E=>E===l);if(d!==void 0){o=d;try{localStorage.setItem(da,d)}catch{}await B(d),z()}}function z(){v.setAttribute("aria-label",`${r("UI_VIZ_CTRL_ZOOM")} −`),N.setAttribute("aria-label",`${r("UI_VIZ_CTRL_ZOOM")} +`),x.textContent=r("UI_VIZ_CTRL_COARSE"),S.setAttribute("aria-label",r("UI_VIZ_CTRL_LANGUAGE")),ue.relabel(),_e.relabel(),p.relabel(),j.relabel(),rt()}function ie(l,d){let E=Wn(l.layout),M=pn(l.scene),O={id:l.room_id,label:l.label,branch:l.branch,gone:l.gone,badges:[...l.badges],unknown:l.unknown,layoutVM:l.layout,layout:E,looks:new Map(l.looks),characters:new Map(l.characters.map(re=>[re.handle,re])),pets:new Map(l.pets.map(re=>[re.seat,re])),owners:new Map([...l.scene.pets.map(([re,we])=>[re,we.owner]),...l.pets.map(re=>[re.seat,re.owner])]),names:new Map(l.characters.map(re=>[re.handle,re.name])),overlay:l.overlay,tl:null,live:null,log:new ln,textVersion:0,ticks:[...l.ticks],caught:[],captions:new Map};O.tl=new un(l.room_id,M,l.window,E,{page:(re,we)=>ha(O,re,we),merged:re=>pa(O,re),changed:()=>fa(O)}),O.live=new dn(M,()=>O.layout),xe(O,l.cards);for(let re of d){if(re.room_id!==O.id)continue;let we=O.captions.get(re.height)??[];we.push(re),O.captions.set(re.height,we)}return O}function xe(l,d){l.log.add(d,performance.now())}function Pe(l,d){(d.kind==="pet_spawn"||d.kind==="pet_poof")&&l.owners.get(d.seat)!==d.owner&&(l.owners.set(d.seat,d.owner),l.textVersion++)}function W(l,d){l.layoutVM=d,l.layout=Wn(d),l.tl.setLayout(l.layout)}function me(l,d,E){for(let M of d){let O=l.looks.get(M.handle);(l.names.get(M.handle)!==M.name||O?.hue!==M.hue||O.accessory!==M.accessory)&&l.textVersion++,l.characters.set(M.handle,M),l.names.set(M.handle,M.name),l.looks.set(M.handle,{hue:M.hue,accessory:M.accessory})}for(let M of E)l.owners.get(M.seat)!==M.owner&&l.textVersion++,l.pets.set(M.seat,M),l.owners.set(M.seat,M.owner)}function fe(l){Ze=l;let d=ne;for(let E of l.rooms)J.worldReloaded(E.room_id,new Set(E.characters.map(M=>M.handle)));ee.clear();for(let E of l.rooms)ee.set(E.room_id,ie(E,l.captions));Ce=l.rooms.map(E=>E.room_id),ne=Br(l,d??e.storage.get().room),Ue(),ot(),pe=null,F.live=!0,F.playing=!1,B(o).then(()=>{z(),In(!0),l.demo&&ma()}),In(!0)}function Ue(){let l=L(),d=_e.filter(),E=ne===null?null:J.get(ne);E!==null?_e.person(E):d.peer!==null&&(l===null||!l.characters.has(d.peer))&&_e.person(null),d.desk!==null&&(l===null||d.desk>=l.layout.desks.length)&&_e.desk(null)}function He(l){switch(l.type){case"timeline":{let d=ee.get(l.room_id);if(d===void 0)return;me(d,l.characters,l.pets);let E=l.events.map(hn);for(let O of E)Pe(d,O);let M=d.tl.append(E,l.h1);for(let O of l.events)O.kind==="request_status"&&d.log.status(O);return xe(d,l.cards),d.ticks.push(...l.ticks),d.id===ne&&F.live?(d.live.push(M),l.cards.length>0&&ue.announce(Q(l.cards[l.cards.length-1])),Ao()):d.live.reset(d.tl.head()),Je(d)}case"room_snapshot":{let d=ee.get(l.room_id);if(d===void 0)return;let E=pn(l.scene);for(let[M,O]of l.scene.pets)d.owners.get(M)!==O.owner&&d.textVersion++,d.owners.set(M,O.owner);return me(d,l.characters,l.pets),d.tl.snapshot(E,l.window),d.live.reset(E),d.ticks.push(...l.ticks),d.caught=[...d.caught,l.window.h1],xe(d,l.cards),d.id===ne&&(F.live?(j.show(E,{live:!0,overlay:d.overlay,speed:1,animate:!1}),j.camera("snapshot"),ue.scene(E,[...d.characters.values()],d.layout)):pe===null&&!d.tl.holds(F.at)&&(pe={h:F.at,play:!1},d.tl.want(F.at))),Je(d)}case"layout":{let d=ee.get(l.room_id);if(d===void 0)return;let E=Xn(d.layoutVM,l.layout);return E!=="reload"&&W(d,E),Je(d)}case"overlay":{let d=ee.get(l.room_id);return d===void 0?void 0:(d.overlay=l.overlay,d.id===ne&&F.live&&j.show(d.live.scene(),{live:!0,overlay:d.overlay,speed:1,animate:!1}),Je(d))}case"room":{let d=ee.get(l.room_id);return d===void 0?void 0:(d.label=l.label,d.branch=l.branch,d.gone=l.gone,d.badges=[...l.badges],d.unknown=l.unknown,Je(d))}default:return}}function Je(l){l.id===ne?rt():vn()}function ot(){ve!==null&&clearTimeout(ve),y!==null&&clearTimeout(y),ve=null,y=null}function wo(l,d,E){let O=l.captions.get(d)?.[0];if(O===void 0){G!==null&&performance.now()>=G&&(P.textContent="",P.classList.remove(A.quote),G=null);return}O.code!==null?(P.textContent=r(O.code),P.classList.remove(A.quote)):(P.textContent=O.text??"",P.classList.add(A.quote)),G=performance.now()+E}function Ao(){ve===null&&pe===null&&(ve=window.setTimeout(()=>yo(),0))}function yo(){ve=null;let l=L();if(l===null||!F.live||pe!==null)return;let d=l.live.beat(()=>l.tl.head());if(d===null)return;if(d.kind==="snap"){l.caught=[...l.caught,d.height],j.show(d.scene,{live:!0,overlay:l.overlay,speed:1,animate:!1}),j.camera("snapshot"),ue.scene(d.scene,[...l.characters.values()],l.layout),rt();return}j.show(d.scene,{live:!0,overlay:l.overlay,speed:1,animate:!0});let E=Xr(ae(),d.events);E?.by==="camera"?j.camera("beat"):E?.by==="rule"&&j.follow(E.desk),wo(l,d.height,$t),ue.scene(d.scene,[...l.characters.values()],l.layout),Co(),$e(),l.live.queued()>0&&(ve=window.setTimeout(()=>yo(),$t))}function kn(l){return F.live?l.live.scene():l.tl.sceneAt(F.at)}function ko(l){let d=L();if(d===null)return;let E=d.tl.sceneAt(F.at);E!==null&&(j.show(E,{live:!1,overlay:null,speed:F.speed,animate:l==="beat"}),j.camera(l),wo(d,F.at,Xt(F.speed)),ue.scene(E,[...d.characters.values()],d.layout)),Qe(),$e()}function Io(l){F.playing=l&&!F.live,y!==null&&clearTimeout(y),y=null,F.playing&&(y=window.setTimeout(()=>So(),Xt(F.speed))),$e()}function So(){y=null;let l=L();if(!(l===null||F.live||!F.playing)){if(pe===null){let d=l.tl.nextHeight(F.at);if(d===null){F.playing=!1,$e();return}F.at=d,ko("beat")}y=window.setTimeout(()=>So(),Xt(F.speed))}}function Eo(l,d){ve!==null&&clearTimeout(ve),ve=null,F.live=!1,F.at=l,ko("seek"),d&&Io(!0)}function Vt(l,d=!1){let E=L();if(E===null||!Number.isSafeInteger(l))return;let M=Math.min(Math.max(l,E.tl.h0),E.tl.top());if(E.tl.holds(M)){pe=null,E.tl.dropTarget(),Eo(M,d);return}pe={h:M,play:d},ve!==null&&clearTimeout(ve),ve=null,E.tl.want(M),$e()}function fa(l){if(l===L()){if(pe!==null){let d=pe;l.tl.holds(d.h)?(pe=null,Eo(d.h,d.play)):l.tl.loading()||(pe=null,F.live&&Ao())}rt()}}function Ro(){let l=L();if(ot(),pe=null,F.live=!0,F.playing=!1,l===null)return rt();l.tl.dropTarget(),l.live.reset(l.tl.head()),j.show(l.live.scene(),{live:!0,overlay:l.overlay,speed:1,animate:!1}),j.camera("seek"),ue.scene(l.live.scene(),[...l.characters.values()],l.layout),rt()}async function ha(l,d,E){let M;try{M=await e.request({r:"timeline",room:l.id,from:d,to:E},be())}catch{return null}if(M.status!==200||!Bc(M.json))return null;let O=M.json;try{return{room:O.room_id,from:O.from,to:O.to,start:pn(O.scene),events:O.events.map(hn),vm:O}}catch{return null}}function pa(l,d){let E=[];for(let M of d){if(M.vm.layout!==null){let O=Xn(l.layoutVM,M.vm.layout);O!=="reload"&&W(l,O)}for(let O of M.events)Pe(l,O);for(let O of M.vm.events)O.kind==="request_status"&&l.log.status(O);xe(l,M.vm.cards),l.tl.h0>0&&M.from<=l.tl.h0&&E.push(...M.events.map(ia).filter(O=>O!==null))}E.length>0&&(l.ticks=[...E,...l.ticks])}function ma(){let l=L();l!==null&&Vt(l.tl.h0,!0)}function vo(l){!ee.has(l)||l===ne||(L()?.tl.dropTarget(),ne=l,e.storage.set({room:l}),ot(),pe=null,F.live=!0,F.playing=!1,_e.person(J.get(l)),_e.desk(null),In(!1))}function In(l){let d=L();j.room(d),d!==null?(d.live.reset(d.tl.head()),j.show(d.live.scene(),{live:!0,overlay:d.overlay,speed:1,animate:!1}),j.camera("room"),ue.scene(d.live.scene(),[...d.characters.values()],d.layout)):ue.scene(null,[],null),l&&(P.textContent=""),rt()}function Oo(l){_e.person(l),Ut(),Qe(),Zt()}function Ut(){ne!==null&&J.filterChanged(ne,_e.filter().peer),ue.refresh()}function Sn(){if(ne===null)return;let l=J.toggle(ne,_e.filter().peer);l!==null?Mo(l):En()}function ga(l){if(ne===null)return;if(ae()===l)return Sn();_e.person(l),Ut();let d=J.toggle(ne,l);d!==null?Mo(d):En()}function Mo(l){_e.person(l),j.camera("start"),En()}function En(){ue.refresh(),Qe(),Zt()}function Co(){let l=L(),d=ae();if(l===null||d===null)return _e.now(null);let E=kn(l);if(E===null)return;let M=O=>l.names.get(O)??O;_e.now({name:M(d),hue:l.looks.get(d)?.hue??null,reason:E.characters.get(d)?.frozen??"?",rows:Jr(Yr(E,l.layout,d),E,M)})}function Zt(){let l=L();if(l===null)return;let d=kn(l);d!==null&&j.show(d,{live:F.live,overlay:F.live?l.overlay:null,speed:F.speed,animate:!1})}function Qe(){let l=L();_e.render(l===null?null:l.log,{replay:!F.live,nowMono:performance.now()}),Co()}function $e(){let l=L();if(l===null)return;let d=l.tl.top(),E=pe!==null?pe.h:F.live?d:F.at;p.update({h0:l.tl.h0,h1:d,at:E,live:F.live,playing:F.playing,speed:F.speed,stale:Nr(Be),canEarlier:l.tl.canEarlier(),ticks:l.ticks,caught:l.caught})}function xo(){let l=Zc[Be];g.hidden=l===null,l!==null&&(g.setAttribute("data-code",l),g.textContent=n.can(l,o)?r(l):l),i.setAttribute("data-state",Be),c.hidden=Ze===null||!Ze.demo,c.textContent=s()?r("UI_VIZ_DEMO_BANNER"):"";let d=L(),E=[];if(Ze!==null&&Ze.rooms.length===0&&E.push(r("UI_VIZ_NO_ROOMS")),d!==null){w.textContent=d.branch===""?d.label:`${d.label} · ${d.branch}`,d.gone&&E.push(r("UI_VIZ_ROOM_GONE"));for(let we of d.badges)E.push(r(we));let M=Ct(d.overlay);if(h.hidden=M===null,M!==null){h.className=A.lamp,h.classList.add(M.down?A.lampDown:M.unreadable?A.lampWarn:A.lampOk),h.title=M.state;let we=Fn(M);h.setAttribute("aria-label",we===null?M.state:`${M.state} · ${r(we)}`),M.down&&E.push(r("UI_VIZ_ROOM_DOWN")),M.unreadable&&E.push(r("UI_VIZ_STATUS_UNREADABLE"))}let O=d.overlay?.offline_min??null;O!==null&&E.push(r("UI_VIZ_LAST_FETCH",{n:O}));let re=kn(d)?.badge??"none";re==="full"?E.push(r("UI_VIZ_BOARD_FULL")):re==="near_full"&&E.push(r("UI_VIZ_BOARD_NEAR_FULL"))}else w.textContent="",h.hidden=!0;k.textContent=s()?E.join(" · "):""}function Rn(){let l=Ce.map(d=>ee.get(d)).filter(d=>d!==void 0);j.map(l.map(d=>({id:d.id,label:d.label,scene:d.tl.head(),looks:d.looks,homeOrder:d.layout.homeOrder,down:d.overlay?.down??!1,noBoard:d.badges.includes("UI_VIZ_NO_BOARD"),gone:d.gone,overlay:d.overlay})),ne,le)}let Lo="",Ft=new Map;function vn(){Rn();let d=Ce.map(O=>ee.get(O)).filter(O=>O!==void 0).map(O=>{let re=O.branch===""?O.label:`${O.label} · ${O.branch}`,we=Fn(Ct(O.overlay));return{id:O.id,text:we===null||!s()?re:`${re} · ${r(we)}`,current:O.id===ne}}),E=JSON.stringify(d);if(E===Lo)return;Lo=E;let M=[...Ft].find(([,O])=>O===document.activeElement)?.[0]??null;Ft.clear(),R.replaceChildren(...d.map(O=>{let re=Z("li",null),we=de(A.room,re,()=>vo(O.id));return we.textContent=O.text,O.current&&we.setAttribute("aria-current","true"),we.addEventListener("focus",()=>{le=O.id,Rn()}),we.addEventListener("blur",()=>{le===O.id&&(le=null),Rn()}),Ft.set(O.id,we),re})),M!==null&&Ft.get(M)?.focus({preventScroll:!0})}function rt(){xo(),vn(),Qe(),$e()}document.addEventListener("keydown",l=>{let d=l.target,E=d instanceof HTMLInputElement||d instanceof HTMLSelectElement||d instanceof HTMLTextAreaElement,M=en(l.key,E,Qt(l));if(M===null)return;let O=L();switch(M){case"live":Ro();break;case"clear_filters":_e.clear(),Ut(),Qe(),Zt();break;case"follow":Sn();break;case"zoom_in":j.zoomBy(1);break;case"zoom_out":j.zoomBy(-1);break;case"step_back":case"step_fwd":case"page_back":case"page_fwd":{if(O===null)return;let re=tn(M,F.live&&pe===null);if(re===null)return;let we=pe!==null?pe.h:F.live?O.tl.top():F.at;l.preventDefault(),Vt(we+re);break}case"select":return}}),window.addEventListener("resize",()=>{j.resize(),vn(),$e()}),window.setInterval(()=>{F.live&&Qe()},Uc);let ba=new on(e,{state:l=>{Be=l,l!=="live"&&l!=="booting"&&l!=="reconnecting"&&ot(),xo(),$e()},world:l=>fe(l),payload:l=>He(l)});z(),ba.start(t)}zc();})();\n';

// viz-asset:app.css
var app_default2 = `/* The page's chrome (12-visualizer §3.6 "Environment palette", §3.7 "Rendering", §3.8 "Panel", §3.11 "Accessibility"), served as
   /app.css from dist/viz.js. One light and one dark token set (prefers-color-scheme); every text colour is a --fg token and every
   --fg token reads at >= 4.5:1 on every --bg token of its theme; the apricot accent (#D97757, both themes) marks the selected
   room, the live pill, the rewind progress and the focus ring, and is never a text colour. The scene keeps its own palette in both
   themes (the canvases). Every class here is a value of the page's enum map (client/a11y.ts CLS), and that map names no other. */

:root {
  color-scheme: light;
  --bg: #F4F2EE;
  --bg-panel: #FFFFFF;
  --bg-quote: #ECE8E2;
  --bg-chip: #E7E3DD;
  --fg: #1C1B22;
  --fg-muted: #4A4754;
  --accent: #D97757;
  --border: #BDB7C2;
}

@media (prefers-color-scheme: dark) {
  :root {
    color-scheme: dark;
    --bg: #141319;
    --bg-panel: #1C1B23;
    --bg-quote: #2A2833;
    --bg-chip: #302E3A;
    --fg: #EEECF3;
    --fg-muted: #B7B3C2;
    --accent: #D97757;
    --border: #4A4756;
  }
}

html, body {
  margin: 0;
  height: 100%;
  background: var(--bg);
  color: var(--fg);
  font: 14px/1.4 system-ui, sans-serif;
}

/* Layout: header; the map, the office and the 340 px log side by side; the rewind bar and the controls below. */
.app {
  display: grid;
  grid-template-rows: auto 1fr auto auto;
  height: 100vh;
}
.top {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 16px;
  padding: 6px 12px;
  background: var(--bg-panel);
  border-bottom: 1px solid var(--border);
}
.banner {
  padding: 2px 8px;
  border: 2px solid var(--accent);
  border-radius: 4px;
  font-weight: 600;
  color: var(--fg);
}
.status {
  font-weight: 600;
  color: var(--fg);
}
.notice {
  color: var(--fg-muted);
}
.lamp {
  display: inline-block;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  border: 1px solid var(--border);
  background: var(--bg-chip);
}
.lamp-ok { background: #5CC86A; }
.lamp-warn { background: #F2C14E; }
.lamp-down { background: #9AA0AE; }

.main {
  display: grid;
  grid-template-columns: auto 1fr 340px;
  min-height: 0;
}
.map {
  overflow-y: auto;
  padding: 8px;
  background: var(--bg-panel);
  border-right: 1px solid var(--border);
}
.rooms {
  list-style: none;
  margin: 0;
  padding: 0;
}
.room {
  font: inherit;
  color: var(--fg);
  background: var(--bg-panel);
  border: 1px solid var(--border);
}
.office {
  display: grid;
  grid-template-rows: 1fr auto;
  min-width: 0;
  min-height: 0;
  background: #22222C;
}
.scroll {
  overflow: auto;
  min-height: 0;
}
.caption {
  min-height: 1.4em;
  padding: 4px 12px;
  background: var(--bg-panel);
  color: var(--fg);
  border-top: 1px solid var(--border);
}

/* Every canvas: integer art pixels, never smoothed (12 §3.7). */
.pixel {
  display: block;
  image-rendering: pixelated;
}

/* The log (12 §3.8): DOM, so text is selectable and read by screen readers. */
.log {
  display: grid;
  grid-template-rows: auto auto 1fr;
  min-height: 0;
  background: var(--bg-panel);
  border-left: 1px solid var(--border);
}
/* The now card (12 §3.8.1, rev 2.5, F32): pinned at the top of the log while the room follows someone; not a card of the list. */
.now {
  grid-row: 1;
  padding: 6px 8px;
  background: var(--bg);
  border-bottom: 1px solid var(--border);
}
.filters {
  grid-row: 2;
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  padding: 6px 8px;
  border-bottom: 1px solid var(--border);
}
.filter {
  font: inherit;
  padding: 2px 8px;
  color: var(--fg);
  background: var(--bg-chip);
  border: 1px solid var(--border);
  border-radius: 12px;
}
.filter[aria-pressed="true"] {
  border-color: var(--accent);
  box-shadow: inset 0 0 0 1px var(--accent);
}
.cards {
  grid-row: 3;
  position: relative;
  overflow-y: auto;
  margin: 0;
  padding: 6px 8px 32px;
  list-style: none;
}
.card {
  margin: 0 0 6px;
  padding: 6px 8px;
  background: var(--bg);
  border: 1px solid var(--border);
  border-radius: 6px;
}
.card-system {
  color: var(--fg-muted);
}
.head {
  display: flex;
  align-items: center;
  gap: 6px;
}
.swatch {
  display: inline-block;
  width: 10px;
  height: 10px;
  border-radius: 3px;
  border: 1px solid var(--border);
}
.hue-0 { background: #d97757; }
.hue-1 { background: #e69f00; }
.hue-2 { background: #56b4e9; }
.hue-3 { background: #009e73; }
.hue-4 { background: #f0e442; }
.hue-5 { background: #0072b2; }
.hue-6 { background: #cf7caa; }
.name {
  font: inherit;
  font-weight: 600;
  padding: 0;
  color: var(--fg);
  background: none;
  border: 0;
  cursor: pointer;
}
.text {
  margin: 2px 0;
}
/* Teammate free text: a visually distinct quoted frame, never styled as the viewer's own text (VIZ-25). */
.quote {
  margin: 4px 0;
  padding: 4px 8px;
  font-style: italic;
  color: var(--fg);
  background: var(--bg-quote);
  border-left: 3px solid var(--border);
}
.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.chip {
  font: 12px/1.4 ui-monospace, monospace;
  padding: 0 6px;
  color: var(--fg);
  background: var(--bg-chip);
  border: 1px solid var(--border);
  border-radius: 10px;
}
.meta {
  font-size: 12px;
  color: var(--fg-muted);
}
.answers {
  list-style: none;
  margin: 4px 0 0 12px;
  padding: 0;
}
.new-pill {
  grid-row: 4;
  position: sticky;
  bottom: 4px;
  left: 50%;
  font: inherit;
  padding: 2px 12px;
  color: var(--fg);
  background: var(--bg-panel);
  border: 2px solid var(--accent);
  border-radius: 12px;
}

/* The rewind bar and the controls (12 §3.9.1, §3.11): reachable by Tab after the log. */
.rewind,
.controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 6px 12px;
  background: var(--bg-panel);
  border-top: 1px solid var(--border);
}
.track {
  flex: 1 1 320px;
  min-width: 200px;
}
.ticks {
  width: 100%;
  height: 8px;
}
.slider {
  width: 100%;
  margin: 0;
  accent-color: var(--accent);
}
.position {
  min-width: 5em;
  color: var(--fg-muted);
  font-variant-numeric: tabular-nums;
}
.control {
  font: inherit;
  padding: 2px 10px;
  color: var(--fg);
  background: var(--bg-chip);
  border: 1px solid var(--border);
  border-radius: 4px;
}
.control[aria-pressed="true"] {
  border-color: var(--accent);
}
.live-pill {
  font: inherit;
  padding: 2px 12px;
  color: var(--fg);
  background: var(--bg-chip);
  border: 2px solid var(--border);
  border-radius: 12px;
}
.live-on {
  border-color: var(--accent);
}
/* Reconnecting: muted text and a dashed border, never an opacity (a composite would draw the text below 4.5:1, VIZ-40). */
.live-off {
  color: var(--fg-muted);
  border-style: dashed;
}

/* Visually hidden, still read by screen readers; shown while one of its buttons has focus (focus is always visible). */
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
.people:focus-within,
.rooms:focus-within {
  position: static;
  width: auto;
  height: auto;
  clip-path: none;
  white-space: normal;
}
.people {
  list-style: none;
  margin: 0;
  padding: 0;
}
.person {
  font: inherit;
  color: var(--fg);
  background: var(--bg-panel);
  border: 1px solid var(--border);
}

:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

/* Reduced motion (12 §3.11): the page's own toggle or the OS setting; nothing in the chrome moves. */
[data-motion="reduced"] * {
  transition: none;
  animation: none;
  scroll-behavior: auto;
}

/* Below 1,100 px the log is a drawer under the office (12 §3.8). */
@media (max-width: 1099px) {
  .main {
    grid-template-columns: auto 1fr;
    grid-template-rows: 1fr minmax(160px, 38vh);
  }
  .log {
    grid-column: 1 / -1;
    border-left: 0;
    border-top: 1px solid var(--border);
  }
}
`;

// viz-asset:demo.jsonl
var demo_default = '{"t":"header","format":"cowork-viz-demo/1","rooms":[{"room":"a","name":"shop-app","branch":"main"}]}\n{"t":"commit","room":"a","height":0,"writer":"c349e764bcf2b0a365a0c6e7aa1e5612/8af98238c4a99738954093f8172c9e67/3","protocol":{"proto":1,"regionSpec":"rs-1","budget":12,"G_s":5,"S_s":1.5},"code":{"changed":false,"seats":[],"base":"8ede60972f4428cae05bb99349b163800e502c98"},"cs":[],"csPaths":{},"ops":["{\\"coauthor_optin\\":false,\\"config_fingerprint\\":{\\"autocrlf\\":\\"\\",\\"eol_attrs\\":\\"\\",\\"filters\\":{},\\"git\\":\\"\\"},\\"display\\":\\"Mina\\",\\"id\\":\\"c349e764bcf2b0a365a0c6e7aa1e5612/8af98238c4a99738954093f8172c9e67/1\\",\\"plugin_sha\\":\\"ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff\\",\\"plugin_version\\":\\"0.1.0-preview\\",\\"proto\\":1,\\"regionSpec\\":\\"rs-1\\",\\"type\\":\\"join\\"}","{\\"custom_refs\\":true,\\"delete\\":true,\\"id\\":\\"c349e764bcf2b0a365a0c6e7aa1e5612/8af98238c4a99738954093f8172c9e67/2\\",\\"lease\\":true,\\"push_options\\":false,\\"two_parent_ok\\":true,\\"type\\":\\"caps\\"}"],"held":[]}\n{"t":"commit","room":"a","height":1,"writer":"e44502a20f79e1cc0b9063e00b7d5271/17c948ec23055ba0ab033dfd692ee473/2","code":{"changed":false,"seats":[],"base":"8ede60972f4428cae05bb99349b163800e502c98"},"cs":[],"csPaths":{},"ops":["{\\"coauthor_optin\\":false,\\"config_fingerprint\\":{\\"autocrlf\\":\\"\\",\\"eol_attrs\\":\\"\\",\\"filters\\":{},\\"git\\":\\"\\"},\\"display\\":\\"Theo\\",\\"id\\":\\"e44502a20f79e1cc0b9063e00b7d5271/17c948ec23055ba0ab033dfd692ee473/1\\",\\"plugin_sha\\":\\"ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff\\",\\"plugin_version\\":\\"0.1.0-preview\\",\\"proto\\":1,\\"regionSpec\\":\\"rs-1\\",\\"type\\":\\"join\\"}"],"held":[]}\n{"t":"commit","room":"a","height":2,"writer":"49c784bc4e0637f4e22d92313e5576b3/ac94cc65ae8d5a50f3d5fd17989f5cfe/2","code":{"changed":false,"seats":[],"base":"8ede60972f4428cae05bb99349b163800e502c98"},"cs":[],"csPaths":{},"ops":["{\\"coauthor_optin\\":false,\\"config_fingerprint\\":{\\"autocrlf\\":\\"\\",\\"eol_attrs\\":\\"\\",\\"filters\\":{},\\"git\\":\\"\\"},\\"display\\":\\"Jun\\",\\"id\\":\\"49c784bc4e0637f4e22d92313e5576b3/ac94cc65ae8d5a50f3d5fd17989f5cfe/1\\",\\"plugin_sha\\":\\"ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff\\",\\"plugin_version\\":\\"0.1.0-preview\\",\\"proto\\":1,\\"regionSpec\\":\\"rs-1\\",\\"type\\":\\"join\\"}"],"held":[]}\n{"t":"commit","room":"a","height":3,"writer":"c349e764bcf2b0a365a0c6e7aa1e5612/8af98238c4a99738954093f8172c9e67/4","code":{"changed":true,"seats":["human"],"base":null},"cs":["c349e764bcf2b0a365a0c6e7aa1e5612/human/1 state=closed seq=0 origin=human checks=skipped paths=3"],"csPaths":{"c349e764bcf2b0a365a0c6e7aa1e5612/human/1":["src/cart.ts","src/price.ts","test/cart.test.ts"]},"ops":[],"held":[],"live":"7c11ad9b5d5805d053873fe86bb695fca25b318b"}\n{"t":"commit","room":"a","height":4,"writer":"e44502a20f79e1cc0b9063e00b7d5271/17c948ec23055ba0ab033dfd692ee473/3","code":{"changed":true,"seats":["human"],"base":null},"cs":["e44502a20f79e1cc0b9063e00b7d5271/human/1 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"e44502a20f79e1cc0b9063e00b7d5271/human/1":["src/cart.ts"]},"ops":[],"held":[],"live":"481691d44ee8352235d8fb90a76e8f930a96f03f"}\n{"t":"commit","room":"a","height":5,"writer":"49c784bc4e0637f4e22d92313e5576b3/ac94cc65ae8d5a50f3d5fd17989f5cfe/3","code":{"changed":true,"seats":["human"],"base":null},"cs":["49c784bc4e0637f4e22d92313e5576b3/human/1 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"49c784bc4e0637f4e22d92313e5576b3/human/1":["README.md"]},"ops":[],"held":[],"live":"686148f61b1a1849637c37183b2f77a4d34842c0"}\n{"t":"commit","room":"a","height":6,"writer":"49c784bc4e0637f4e22d92313e5576b3/ac94cc65ae8d5a50f3d5fd17989f5cfe/4","code":{"changed":true,"seats":["human"],"base":null},"cs":["49c784bc4e0637f4e22d92313e5576b3/human/2 state=closed seq=0 origin=human checks=skipped paths=300"],"csPaths":{},"ops":[],"held":[],"live":"8474b9feafe6c20943dcbd9aea94940b49a94d99"}\n{"t":"commit","room":"a","height":7,"writer":"e44502a20f79e1cc0b9063e00b7d5271/17c948ec23055ba0ab033dfd692ee473/4","code":{"changed":true,"seats":["human"],"base":null},"cs":["e44502a20f79e1cc0b9063e00b7d5271/human/2 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"e44502a20f79e1cc0b9063e00b7d5271/human/2":["test/price.test.ts"]},"ops":[],"held":[],"live":"9ab355cbd7b1fc5856d124f1c1bafd085e33a6b6"}\n{"t":"commit","room":"a","height":8,"writer":"c349e764bcf2b0a365a0c6e7aa1e5612/8af98238c4a99738954093f8172c9e67/5","code":{"changed":true,"seats":["human"],"base":null},"cs":["c349e764bcf2b0a365a0c6e7aa1e5612/human/2 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"c349e764bcf2b0a365a0c6e7aa1e5612/human/2":["src/ui/cart_view.tsx"]},"ops":[],"held":[],"live":"767a8dc9afb747583cf9b3831282f91b8de98234"}\n{"t":"commit","room":"a","height":9,"writer":"49c784bc4e0637f4e22d92313e5576b3/ac94cc65ae8d5a50f3d5fd17989f5cfe/5","code":{"changed":true,"seats":["human"],"base":null},"cs":["49c784bc4e0637f4e22d92313e5576b3/human/3 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"49c784bc4e0637f4e22d92313e5576b3/human/3":["package.json"]},"ops":[],"held":[],"live":"2bcbb5fa1fe8bafa84f11d51277166fec41216e3"}\n{"t":"commit","room":"a","height":10,"writer":"e44502a20f79e1cc0b9063e00b7d5271/17c948ec23055ba0ab033dfd692ee473/5","code":{"changed":true,"seats":["human"],"base":null},"cs":["e44502a20f79e1cc0b9063e00b7d5271/human/3 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"e44502a20f79e1cc0b9063e00b7d5271/human/3":["src/checkout.ts"]},"ops":[],"held":[],"live":"f9510800002445318df9f7ce5faf47363ee1a60e"}\n{"t":"commit","room":"a","height":11,"writer":"c349e764bcf2b0a365a0c6e7aa1e5612/8af98238c4a99738954093f8172c9e67/7","code":{"changed":false,"seats":["human"],"base":null},"cs":[],"csPaths":{},"ops":["{\\"cid\\":\\"DV10SA7F\\",\\"id\\":\\"c349e764bcf2b0a365a0c6e7aa1e5612/8af98238c4a99738954093f8172c9e67/6\\",\\"kind\\":\\"freeze\\",\\"reason_code\\":\\"EPOCH\\",\\"refs\\":[],\\"type\\":\\"event\\"}"],"held":[]}\n{"t":"commit","room":"a","height":12,"writer":"49c784bc4e0637f4e22d92313e5576b3/ac94cc65ae8d5a50f3d5fd17989f5cfe/7","code":{"changed":false,"seats":["human"],"base":null},"cs":[],"csPaths":{},"ops":["{\\"cid\\":\\"5FKD5QH0\\",\\"id\\":\\"49c784bc4e0637f4e22d92313e5576b3/ac94cc65ae8d5a50f3d5fd17989f5cfe/6\\",\\"kind\\":\\"health\\",\\"reason_code\\":\\"HOST_THROTTLED\\",\\"refs\\":[],\\"type\\":\\"event\\"}"],"held":[]}\n{"t":"commit","room":"a","height":13,"writer":"e44502a20f79e1cc0b9063e00b7d5271/17c948ec23055ba0ab033dfd692ee473/6","code":{"changed":true,"seats":["human"],"base":null},"cs":["e44502a20f79e1cc0b9063e00b7d5271/human/4 state=closed seq=0 origin=human checks=skipped paths=2"],"csPaths":{"e44502a20f79e1cc0b9063e00b7d5271/human/4":["src/cart.ts","test/cart.test.ts"]},"ops":[],"held":[],"live":"bdf0aede8e98b3db2de071cd477e8abd24d3f32d"}\n{"t":"commit","room":"a","height":14,"writer":"49c784bc4e0637f4e22d92313e5576b3/ac94cc65ae8d5a50f3d5fd17989f5cfe/8","code":{"changed":true,"seats":["human"],"base":null},"cs":["49c784bc4e0637f4e22d92313e5576b3/human/4 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"49c784bc4e0637f4e22d92313e5576b3/human/4":["README.md"]},"ops":[],"held":[],"live":"7506770aee844d845f3910edd7b05b5bf7b3626e"}\n{"t":"commit","room":"a","height":15,"writer":"e44502a20f79e1cc0b9063e00b7d5271/17c948ec23055ba0ab033dfd692ee473/7","code":{"changed":true,"seats":["human"],"base":null},"cs":["e44502a20f79e1cc0b9063e00b7d5271/human/5 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"e44502a20f79e1cc0b9063e00b7d5271/human/5":["src/ui/button.tsx"]},"ops":[],"held":[],"live":"9f3ed2823e4e58eb0805df4d68d3ef77959b9380"}\n{"t":"commit","room":"a","height":16,"writer":"c349e764bcf2b0a365a0c6e7aa1e5612/8af98238c4a99738954093f8172c9e67/9","code":{"changed":false,"seats":["human"],"base":null},"cs":[],"csPaths":{},"ops":["{\\"cid\\":\\"H9DW7TTV\\",\\"id\\":\\"c349e764bcf2b0a365a0c6e7aa1e5612/8af98238c4a99738954093f8172c9e67/8\\",\\"kind\\":\\"unfreeze\\",\\"reason_code\\":\\"EPOCH\\",\\"refs\\":[],\\"type\\":\\"event\\"}"],"held":[]}\n{"t":"commit","room":"a","height":17,"writer":"c349e764bcf2b0a365a0c6e7aa1e5612/8af98238c4a99738954093f8172c9e67/10","code":{"changed":true,"seats":["human"],"base":null},"cs":["c349e764bcf2b0a365a0c6e7aa1e5612/human/3 state=closed seq=0 origin=human checks=skipped paths=2"],"csPaths":{"c349e764bcf2b0a365a0c6e7aa1e5612/human/3":["src/ui/button.tsx","src/ui/cart_view.tsx"]},"ops":[],"held":[],"live":"fe4db023e0689cab6f7c2ea0a80afb35dd56c9c0"}\n{"t":"commit","room":"a","height":18,"writer":"49c784bc4e0637f4e22d92313e5576b3/ac94cc65ae8d5a50f3d5fd17989f5cfe/9","code":{"changed":true,"seats":["human"],"base":null},"cs":["49c784bc4e0637f4e22d92313e5576b3/human/5 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"49c784bc4e0637f4e22d92313e5576b3/human/5":["package.json"]},"ops":[],"held":[],"live":"15f6fff86250aeb7a21ee3cb5b7b3223fa93dab0"}\n{"t":"commit","room":"a","height":19,"writer":"e44502a20f79e1cc0b9063e00b7d5271/17c948ec23055ba0ab033dfd692ee473/8","code":{"changed":true,"seats":["human"],"base":null},"cs":["e44502a20f79e1cc0b9063e00b7d5271/human/6 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"e44502a20f79e1cc0b9063e00b7d5271/human/6":["src/price.ts"]},"ops":[],"held":[],"live":"3cfe2fcbdd859bdc735119b5b734f4abc5c8b0a9"}\n{"t":"commit","room":"a","height":20,"writer":"49c784bc4e0637f4e22d92313e5576b3/ac94cc65ae8d5a50f3d5fd17989f5cfe/11","code":{"changed":false,"seats":["human"],"base":null},"cs":[],"csPaths":{},"ops":["{\\"cid\\":\\"FXCX4KKE\\",\\"id\\":\\"49c784bc4e0637f4e22d92313e5576b3/ac94cc65ae8d5a50f3d5fd17989f5cfe/10\\",\\"kind\\":\\"nonretryable\\",\\"reason_code\\":\\"NONRETRYABLE\\",\\"refs\\":[],\\"type\\":\\"event\\"}"],"held":[]}\n{"t":"commit","room":"a","height":21,"writer":"c349e764bcf2b0a365a0c6e7aa1e5612/8af98238c4a99738954093f8172c9e67/11","code":{"changed":true,"seats":["human"],"base":null},"cs":["c349e764bcf2b0a365a0c6e7aa1e5612/human/4 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"c349e764bcf2b0a365a0c6e7aa1e5612/human/4":["test/cart.test.ts"]},"ops":[],"held":[],"live":"db37de014120a21cbf6e2c6cfd2146e2b31b015c"}\n{"t":"commit","room":"a","height":22,"writer":"e44502a20f79e1cc0b9063e00b7d5271/17c948ec23055ba0ab033dfd692ee473/9","code":{"changed":true,"seats":["human"],"base":null},"cs":["e44502a20f79e1cc0b9063e00b7d5271/human/7 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"e44502a20f79e1cc0b9063e00b7d5271/human/7":["src/checkout.ts"]},"ops":[],"held":[],"live":"008b4688fd33ea3c2f8657ac53676712d7939cac"}\n{"t":"commit","room":"a","height":23,"writer":"49c784bc4e0637f4e22d92313e5576b3/ac94cc65ae8d5a50f3d5fd17989f5cfe/12","code":{"changed":true,"seats":["human"],"base":null},"cs":["49c784bc4e0637f4e22d92313e5576b3/human/6 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"49c784bc4e0637f4e22d92313e5576b3/human/6":["docs/setup.md"]},"ops":[],"held":[],"live":"17d6a805b4abefcdef9656cf2621dcabb763c9cf"}\n{"t":"commit","room":"a","height":24,"writer":"e44502a20f79e1cc0b9063e00b7d5271/9e0bc86c74b80df6834e18f835eab70f/2","code":{"changed":false,"seats":["human"],"base":null},"cs":[],"csPaths":{},"ops":["{\\"coauthor_optin\\":false,\\"config_fingerprint\\":{\\"autocrlf\\":\\"\\",\\"eol_attrs\\":\\"\\",\\"filters\\":{},\\"git\\":\\"\\"},\\"display\\":\\"Theo\\",\\"id\\":\\"e44502a20f79e1cc0b9063e00b7d5271/9e0bc86c74b80df6834e18f835eab70f/1\\",\\"plugin_sha\\":\\"ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff\\",\\"plugin_version\\":\\"0.1.0-preview\\",\\"proto\\":1,\\"regionSpec\\":\\"rs-1\\",\\"type\\":\\"join\\"}"],"held":[]}\n{"t":"commit","room":"a","height":25,"writer":"e44502a20f79e1cc0b9063e00b7d5271/9e0bc86c74b80df6834e18f835eab70f/3","code":{"changed":true,"seats":["human"],"base":null},"cs":["e44502a20f79e1cc0b9063e00b7d5271/human/8 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"e44502a20f79e1cc0b9063e00b7d5271/human/8":["src/cart.ts"]},"ops":[],"held":[],"live":"7e628bd6c9d8fa679de50c34e2d6222c0ca37080"}\n{"t":"commit","room":"a","height":26,"writer":"c349e764bcf2b0a365a0c6e7aa1e5612/8af98238c4a99738954093f8172c9e67/12","code":{"changed":true,"seats":["human"],"base":null},"cs":["c349e764bcf2b0a365a0c6e7aa1e5612/human/5 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"c349e764bcf2b0a365a0c6e7aa1e5612/human/5":["README.md"]},"ops":[],"held":[],"live":"c3007b92ba7d9a931a0d44d2173598fe22ab041c"}\n{"t":"commit","room":"a","height":27,"writer":"49c784bc4e0637f4e22d92313e5576b3/ac94cc65ae8d5a50f3d5fd17989f5cfe/13","code":{"changed":true,"seats":["human"],"base":null},"cs":["49c784bc4e0637f4e22d92313e5576b3/human/7 state=closed seq=0 origin=human checks=skipped paths=2"],"csPaths":{"49c784bc4e0637f4e22d92313e5576b3/human/7":["README.md","package.json"]},"ops":[],"held":[],"live":"2beebdae4de7a857555e5c218530d28252818cf1"}\n{"t":"commit","room":"a","height":28,"writer":"e44502a20f79e1cc0b9063e00b7d5271/9e0bc86c74b80df6834e18f835eab70f/4","code":{"changed":true,"seats":["human"],"base":null},"cs":["e44502a20f79e1cc0b9063e00b7d5271/human/9 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"e44502a20f79e1cc0b9063e00b7d5271/human/9":["test/price.test.ts"]},"ops":[],"held":[],"live":"6179726826ba218af611f504f671ef80dfcf0aee"}\n{"t":"commit","room":"a","height":29,"writer":"c349e764bcf2b0a365a0c6e7aa1e5612/8af98238c4a99738954093f8172c9e67/13","code":{"changed":true,"seats":["human"],"base":null},"cs":["c349e764bcf2b0a365a0c6e7aa1e5612/human/6 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"c349e764bcf2b0a365a0c6e7aa1e5612/human/6":["src/price.ts"]},"ops":[],"held":[],"live":"d5075133ae364899b166fdfdffc360968e71e267"}\n{"t":"commit","room":"a","height":30,"writer":"49c784bc4e0637f4e22d92313e5576b3/ac94cc65ae8d5a50f3d5fd17989f5cfe/14","code":{"changed":true,"seats":["human"],"base":null},"cs":["49c784bc4e0637f4e22d92313e5576b3/human/8 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"49c784bc4e0637f4e22d92313e5576b3/human/8":["package.json"]},"ops":[],"held":[],"live":"dc4e8327fb5e493b207062916533a99601ee1e0e"}\n{"t":"commit","room":"a","height":31,"writer":"c349e764bcf2b0a365a0c6e7aa1e5612/8af98238c4a99738954093f8172c9e67/14","code":{"changed":true,"seats":["human"],"base":null},"cs":["c349e764bcf2b0a365a0c6e7aa1e5612/human/7 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"c349e764bcf2b0a365a0c6e7aa1e5612/human/7":["src/cart.ts"]},"ops":[],"held":[],"live":"4a564e60589736531b264a46a87514488fe3eede"}\n{"t":"commit","room":"a","height":32,"writer":"e44502a20f79e1cc0b9063e00b7d5271/9e0bc86c74b80df6834e18f835eab70f/5","code":{"changed":true,"seats":["human"],"base":null},"cs":["e44502a20f79e1cc0b9063e00b7d5271/human/10 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"e44502a20f79e1cc0b9063e00b7d5271/human/10":["src/checkout.ts"]},"ops":[],"held":[],"live":"7498e2c46a5b58ac6407bb0c90d56eaf597d377c"}\n{"t":"commit","room":"a","height":33,"writer":"c349e764bcf2b0a365a0c6e7aa1e5612/8af98238c4a99738954093f8172c9e67/15","code":{"changed":true,"seats":["human"],"base":null},"cs":["c349e764bcf2b0a365a0c6e7aa1e5612/human/8 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"c349e764bcf2b0a365a0c6e7aa1e5612/human/8":["src/price.ts"]},"ops":[],"held":[],"live":"79157ab977cd3bb123d6a9b6fbd13a3c90246ab1"}\n{"t":"commit","room":"a","height":34,"writer":"e44502a20f79e1cc0b9063e00b7d5271/9e0bc86c74b80df6834e18f835eab70f/6","code":{"changed":true,"seats":["human"],"base":null},"cs":["e44502a20f79e1cc0b9063e00b7d5271/human/11 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"e44502a20f79e1cc0b9063e00b7d5271/human/11":["test/price.test.ts"]},"ops":[],"held":[],"live":"cead60865a92f108da8c856678b3407c2d179b04"}\n{"t":"commit","room":"a","height":35,"writer":"c349e764bcf2b0a365a0c6e7aa1e5612/8af98238c4a99738954093f8172c9e67/16","code":{"changed":true,"seats":["human"],"base":null},"cs":["c349e764bcf2b0a365a0c6e7aa1e5612/human/9 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"c349e764bcf2b0a365a0c6e7aa1e5612/human/9":["src/ui/cart_view.tsx"]},"ops":[],"held":[],"live":"2e9c4dee6c91398ebfa3741b0f7561096241d3d4"}\n{"t":"commit","room":"a","height":36,"writer":"e44502a20f79e1cc0b9063e00b7d5271/9e0bc86c74b80df6834e18f835eab70f/7","code":{"changed":true,"seats":["human"],"base":null},"cs":["e44502a20f79e1cc0b9063e00b7d5271/human/12 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"e44502a20f79e1cc0b9063e00b7d5271/human/12":["src/ui/button.tsx"]},"ops":[],"held":[],"live":"ba26b97df1209df951dd4eeb69b67f3e255d4c23"}\n{"t":"commit","room":"a","height":37,"writer":"c349e764bcf2b0a365a0c6e7aa1e5612/8af98238c4a99738954093f8172c9e67/17","code":{"changed":true,"seats":["human"],"base":null},"cs":["c349e764bcf2b0a365a0c6e7aa1e5612/human/10 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"c349e764bcf2b0a365a0c6e7aa1e5612/human/10":["test/cart.test.ts"]},"ops":[],"held":[],"live":"05e3e589891095f2de896cffa084025949a76f11"}\n{"t":"commit","room":"a","height":38,"writer":"e44502a20f79e1cc0b9063e00b7d5271/9e0bc86c74b80df6834e18f835eab70f/8","code":{"changed":true,"seats":["human"],"base":null},"cs":["e44502a20f79e1cc0b9063e00b7d5271/human/13 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"e44502a20f79e1cc0b9063e00b7d5271/human/13":["src/cart.ts"]},"ops":[],"held":[],"live":"66bdebfda2c15cf576546d28763e00d3b7c2852f"}\n{"t":"commit","room":"a","height":39,"writer":"c349e764bcf2b0a365a0c6e7aa1e5612/8af98238c4a99738954093f8172c9e67/18","code":{"changed":true,"seats":["human"],"base":null},"cs":["c349e764bcf2b0a365a0c6e7aa1e5612/human/11 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"c349e764bcf2b0a365a0c6e7aa1e5612/human/11":["README.md"]},"ops":[],"held":[],"live":"5ac738d5a6fe1ef3f65fe34d8baabb9da0bb14ee"}\n{"t":"commit","room":"a","height":40,"writer":"e44502a20f79e1cc0b9063e00b7d5271/9e0bc86c74b80df6834e18f835eab70f/9","code":{"changed":true,"seats":["human"],"base":null},"cs":["e44502a20f79e1cc0b9063e00b7d5271/human/14 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"e44502a20f79e1cc0b9063e00b7d5271/human/14":["src/checkout.ts"]},"ops":[],"held":[],"live":"308ca6045e8b51cda8ea6b626dd5d026fc87ece1"}\n{"t":"commit","room":"a","height":41,"writer":"c349e764bcf2b0a365a0c6e7aa1e5612/8af98238c4a99738954093f8172c9e67/19","code":{"changed":true,"seats":["human"],"base":null},"cs":["c349e764bcf2b0a365a0c6e7aa1e5612/human/12 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"c349e764bcf2b0a365a0c6e7aa1e5612/human/12":["src/cart.ts"]},"ops":[],"held":[],"live":"9326921abba3d3f6cace85a6dcd96881fc2f866f"}\n{"t":"commit","room":"a","height":42,"writer":"e44502a20f79e1cc0b9063e00b7d5271/9e0bc86c74b80df6834e18f835eab70f/10","code":{"changed":true,"seats":["human"],"base":null},"cs":["e44502a20f79e1cc0b9063e00b7d5271/human/15 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"e44502a20f79e1cc0b9063e00b7d5271/human/15":["test/price.test.ts"]},"ops":[],"held":[],"live":"7a4dc03f3ebc810d24f95dd787364c63217a4b70"}\n{"t":"commit","room":"a","height":43,"writer":"c349e764bcf2b0a365a0c6e7aa1e5612/8af98238c4a99738954093f8172c9e67/20","code":{"changed":true,"seats":["human"],"base":null},"cs":["c349e764bcf2b0a365a0c6e7aa1e5612/human/13 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"c349e764bcf2b0a365a0c6e7aa1e5612/human/13":["src/price.ts"]},"ops":[],"held":[],"live":"a8dabc4125e0540d11c1099d2db2d4cda542ab48"}\n{"t":"commit","room":"a","height":44,"writer":"e44502a20f79e1cc0b9063e00b7d5271/9e0bc86c74b80df6834e18f835eab70f/11","code":{"changed":true,"seats":["human"],"base":null},"cs":["e44502a20f79e1cc0b9063e00b7d5271/human/16 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"e44502a20f79e1cc0b9063e00b7d5271/human/16":["src/ui/button.tsx"]},"ops":[],"held":[],"live":"5952fec25ef9dcb50f97055340e52ee97caa4a33"}\n{"t":"commit","room":"a","height":45,"writer":"c349e764bcf2b0a365a0c6e7aa1e5612/8af98238c4a99738954093f8172c9e67/21","code":{"changed":true,"seats":["human"],"base":null},"cs":["c349e764bcf2b0a365a0c6e7aa1e5612/human/14 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"c349e764bcf2b0a365a0c6e7aa1e5612/human/14":["src/ui/cart_view.tsx"]},"ops":[],"held":[],"live":"75677aeaa4f48dc9a644122678eb53fc5277803c"}\n{"t":"commit","room":"a","height":46,"writer":"e44502a20f79e1cc0b9063e00b7d5271/9e0bc86c74b80df6834e18f835eab70f/12","code":{"changed":true,"seats":["human"],"base":null},"cs":["e44502a20f79e1cc0b9063e00b7d5271/human/17 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"e44502a20f79e1cc0b9063e00b7d5271/human/17":["src/cart.ts"]},"ops":[],"held":[],"live":"8855b752b2d45a3b4ae54dc16d62459d929730db"}\n{"t":"commit","room":"a","height":47,"writer":"c349e764bcf2b0a365a0c6e7aa1e5612/8af98238c4a99738954093f8172c9e67/22","code":{"changed":true,"seats":["human"],"base":null},"cs":["c349e764bcf2b0a365a0c6e7aa1e5612/human/15 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"c349e764bcf2b0a365a0c6e7aa1e5612/human/15":["test/cart.test.ts"]},"ops":[],"held":[],"live":"3da9d5fbad82827c94367bf994e593c604b4da13"}\n{"t":"commit","room":"a","height":48,"writer":"e44502a20f79e1cc0b9063e00b7d5271/9e0bc86c74b80df6834e18f835eab70f/13","code":{"changed":true,"seats":["human"],"base":null},"cs":["e44502a20f79e1cc0b9063e00b7d5271/human/18 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"e44502a20f79e1cc0b9063e00b7d5271/human/18":["src/checkout.ts"]},"ops":[],"held":[],"live":"4afd9dba937a1c2d4d5090651fb8eeda5f336d1c"}\n{"t":"commit","room":"a","height":49,"writer":"c349e764bcf2b0a365a0c6e7aa1e5612/8af98238c4a99738954093f8172c9e67/23","code":{"changed":true,"seats":["human"],"base":null},"cs":["c349e764bcf2b0a365a0c6e7aa1e5612/human/16 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"c349e764bcf2b0a365a0c6e7aa1e5612/human/16":["README.md"]},"ops":[],"held":[],"live":"0dad9eefda973fa63d473aa80c601829ffda7140"}\n{"t":"commit","room":"a","height":50,"writer":"e44502a20f79e1cc0b9063e00b7d5271/9e0bc86c74b80df6834e18f835eab70f/14","code":{"changed":true,"seats":["human"],"base":null},"cs":["e44502a20f79e1cc0b9063e00b7d5271/human/19 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"e44502a20f79e1cc0b9063e00b7d5271/human/19":["test/price.test.ts"]},"ops":[],"held":[],"live":"8d6c01ce9187e257214ee2b96a182745118501dc"}\n{"t":"commit","room":"a","height":51,"writer":"c349e764bcf2b0a365a0c6e7aa1e5612/8af98238c4a99738954093f8172c9e67/24","code":{"changed":true,"seats":["human"],"base":null},"cs":["c349e764bcf2b0a365a0c6e7aa1e5612/human/17 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"c349e764bcf2b0a365a0c6e7aa1e5612/human/17":["src/cart.ts"]},"ops":[],"held":[],"live":"e10c13c456eb98fa5121bfb873d7101ae400907d"}\n{"t":"commit","room":"a","height":52,"writer":"e44502a20f79e1cc0b9063e00b7d5271/9e0bc86c74b80df6834e18f835eab70f/15","code":{"changed":true,"seats":["human"],"base":null},"cs":["e44502a20f79e1cc0b9063e00b7d5271/human/20 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"e44502a20f79e1cc0b9063e00b7d5271/human/20":["src/ui/button.tsx"]},"ops":[],"held":[],"live":"e2e5beee168509d91f663133829eaf726627fc15"}\n{"t":"commit","room":"a","height":53,"writer":"c349e764bcf2b0a365a0c6e7aa1e5612/8af98238c4a99738954093f8172c9e67/25","code":{"changed":true,"seats":["human"],"base":null},"cs":["c349e764bcf2b0a365a0c6e7aa1e5612/human/18 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"c349e764bcf2b0a365a0c6e7aa1e5612/human/18":["src/price.ts"]},"ops":[],"held":[],"live":"1ed53de1b590b685ba93acffe79aef73bd60249c"}\n{"t":"commit","room":"a","height":54,"writer":"e44502a20f79e1cc0b9063e00b7d5271/9e0bc86c74b80df6834e18f835eab70f/16","code":{"changed":true,"seats":["human"],"base":null},"cs":["e44502a20f79e1cc0b9063e00b7d5271/human/21 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"e44502a20f79e1cc0b9063e00b7d5271/human/21":["src/cart.ts"]},"ops":[],"held":[],"live":"cceb2199536d2c6d15e21d4f7ac89fa9d3d082d7"}\n{"t":"commit","room":"a","height":55,"writer":"c349e764bcf2b0a365a0c6e7aa1e5612/8af98238c4a99738954093f8172c9e67/26","code":{"changed":true,"seats":["human"],"base":null},"cs":["c349e764bcf2b0a365a0c6e7aa1e5612/human/19 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"c349e764bcf2b0a365a0c6e7aa1e5612/human/19":["src/ui/cart_view.tsx"]},"ops":[],"held":[],"live":"fa5d74529764e191d04ad0b2a462fec9cc2725a0"}\n{"t":"commit","room":"a","height":56,"writer":"e44502a20f79e1cc0b9063e00b7d5271/9e0bc86c74b80df6834e18f835eab70f/17","code":{"changed":true,"seats":["human"],"base":null},"cs":["e44502a20f79e1cc0b9063e00b7d5271/human/22 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"e44502a20f79e1cc0b9063e00b7d5271/human/22":["src/checkout.ts"]},"ops":[],"held":[],"live":"4f19be3bb343646f5520ef6fa8d3d62081280366"}\n{"t":"commit","room":"a","height":57,"writer":"c349e764bcf2b0a365a0c6e7aa1e5612/8af98238c4a99738954093f8172c9e67/27","code":{"changed":true,"seats":["human"],"base":null},"cs":["c349e764bcf2b0a365a0c6e7aa1e5612/human/20 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"c349e764bcf2b0a365a0c6e7aa1e5612/human/20":["test/cart.test.ts"]},"ops":[],"held":[],"live":"ed152ac9b7fc37f8c1403e012a4b843353d81541"}\n{"t":"commit","room":"a","height":58,"writer":"e44502a20f79e1cc0b9063e00b7d5271/9e0bc86c74b80df6834e18f835eab70f/18","code":{"changed":true,"seats":["human"],"base":null},"cs":["e44502a20f79e1cc0b9063e00b7d5271/human/23 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"e44502a20f79e1cc0b9063e00b7d5271/human/23":["test/price.test.ts"]},"ops":[],"held":[],"live":"ca8522956802a4a77667d25691f13da972db476c"}\n{"t":"commit","room":"a","height":59,"writer":"c349e764bcf2b0a365a0c6e7aa1e5612/8af98238c4a99738954093f8172c9e67/28","code":{"changed":true,"seats":["human"],"base":null},"cs":["c349e764bcf2b0a365a0c6e7aa1e5612/human/21 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"c349e764bcf2b0a365a0c6e7aa1e5612/human/21":["README.md"]},"ops":[],"held":[],"live":"2b0dc65ee51f6dbbe4e6dff7659a04a434f78935"}\n{"t":"commit","room":"a","height":60,"writer":"e44502a20f79e1cc0b9063e00b7d5271/9e0bc86c74b80df6834e18f835eab70f/19","code":{"changed":true,"seats":["human"],"base":null},"cs":["e44502a20f79e1cc0b9063e00b7d5271/human/24 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"e44502a20f79e1cc0b9063e00b7d5271/human/24":["src/ui/button.tsx"]},"ops":[],"held":[],"live":"9ddf286f3465afe530355df6c63d396969489997"}\n{"t":"commit","room":"a","height":61,"writer":"c349e764bcf2b0a365a0c6e7aa1e5612/8af98238c4a99738954093f8172c9e67/29","code":{"changed":true,"seats":["human"],"base":null},"cs":["c349e764bcf2b0a365a0c6e7aa1e5612/human/22 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"c349e764bcf2b0a365a0c6e7aa1e5612/human/22":["src/cart.ts"]},"ops":[],"held":[],"live":"de0e5f9358a8c6e4d4a496aa1d92bea84149fd2b"}\n{"t":"commit","room":"a","height":62,"writer":"e44502a20f79e1cc0b9063e00b7d5271/9e0bc86c74b80df6834e18f835eab70f/20","code":{"changed":true,"seats":["human"],"base":null},"cs":["e44502a20f79e1cc0b9063e00b7d5271/human/25 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"e44502a20f79e1cc0b9063e00b7d5271/human/25":["src/cart.ts"]},"ops":[],"held":[],"live":"d25b8be74503d3f5e29e08a2f71353668f2d2c85"}\n{"t":"commit","room":"a","height":63,"writer":"c349e764bcf2b0a365a0c6e7aa1e5612/8af98238c4a99738954093f8172c9e67/30","code":{"changed":true,"seats":["human"],"base":null},"cs":["c349e764bcf2b0a365a0c6e7aa1e5612/human/23 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"c349e764bcf2b0a365a0c6e7aa1e5612/human/23":["src/price.ts"]},"ops":[],"held":[],"live":"917fa796438f619e58b3fbb0cd52a69cc5a7ba3e"}\n{"t":"commit","room":"a","height":64,"writer":"e44502a20f79e1cc0b9063e00b7d5271/9e0bc86c74b80df6834e18f835eab70f/21","code":{"changed":true,"seats":["human"],"base":null},"cs":["e44502a20f79e1cc0b9063e00b7d5271/human/26 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"e44502a20f79e1cc0b9063e00b7d5271/human/26":["src/checkout.ts"]},"ops":[],"held":[],"live":"7de912bc8dadfbdbb3859c9a7fdabc966c78ef74"}\n{"t":"commit","room":"a","height":65,"writer":"c349e764bcf2b0a365a0c6e7aa1e5612/8af98238c4a99738954093f8172c9e67/31","code":{"changed":true,"seats":["human"],"base":null},"cs":["c349e764bcf2b0a365a0c6e7aa1e5612/human/24 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"c349e764bcf2b0a365a0c6e7aa1e5612/human/24":["src/ui/cart_view.tsx"]},"ops":[],"held":[],"live":"39f7dab5e80532b2e6e1f5da69029e1d2fdc0b48"}\n{"t":"commit","room":"a","height":66,"writer":"e44502a20f79e1cc0b9063e00b7d5271/9e0bc86c74b80df6834e18f835eab70f/22","code":{"changed":true,"seats":["human"],"base":null},"cs":["e44502a20f79e1cc0b9063e00b7d5271/human/27 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"e44502a20f79e1cc0b9063e00b7d5271/human/27":["test/price.test.ts"]},"ops":[],"held":[],"live":"dd5e41e95e2b770e293433aa481edd82b8834daa"}\n{"t":"commit","room":"a","height":67,"writer":"c349e764bcf2b0a365a0c6e7aa1e5612/8af98238c4a99738954093f8172c9e67/32","code":{"changed":true,"seats":["human"],"base":null},"cs":["c349e764bcf2b0a365a0c6e7aa1e5612/human/25 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"c349e764bcf2b0a365a0c6e7aa1e5612/human/25":["test/cart.test.ts"]},"ops":[],"held":[],"live":"4612a4c6f744c106d5e4e606eecfb368380fc95c"}\n{"t":"commit","room":"a","height":68,"writer":"e44502a20f79e1cc0b9063e00b7d5271/9e0bc86c74b80df6834e18f835eab70f/23","code":{"changed":true,"seats":["human"],"base":null},"cs":["e44502a20f79e1cc0b9063e00b7d5271/human/28 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"e44502a20f79e1cc0b9063e00b7d5271/human/28":["src/ui/button.tsx"]},"ops":[],"held":[],"live":"ece4a23e075520753034d0db7884ee5ca4d9b866"}\n{"t":"commit","room":"a","height":69,"writer":"c349e764bcf2b0a365a0c6e7aa1e5612/8af98238c4a99738954093f8172c9e67/33","code":{"changed":true,"seats":["human"],"base":null},"cs":["c349e764bcf2b0a365a0c6e7aa1e5612/human/26 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"c349e764bcf2b0a365a0c6e7aa1e5612/human/26":["README.md"]},"ops":[],"held":[],"live":"112ff9e3a904e326ff379474157235822f357c8d"}\n{"t":"commit","room":"a","height":70,"writer":"e44502a20f79e1cc0b9063e00b7d5271/9e0bc86c74b80df6834e18f835eab70f/24","code":{"changed":true,"seats":["human"],"base":null},"cs":["e44502a20f79e1cc0b9063e00b7d5271/human/29 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"e44502a20f79e1cc0b9063e00b7d5271/human/29":["src/cart.ts"]},"ops":[],"held":[],"live":"de08dd77cf1c54cddcdd889cd4cfd461af276f2b"}\n{"t":"commit","room":"a","height":71,"writer":"c349e764bcf2b0a365a0c6e7aa1e5612/8af98238c4a99738954093f8172c9e67/34","code":{"changed":true,"seats":["human"],"base":null},"cs":["c349e764bcf2b0a365a0c6e7aa1e5612/human/27 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"c349e764bcf2b0a365a0c6e7aa1e5612/human/27":["src/cart.ts"]},"ops":[],"held":[],"live":"facd92b2565e2075d08b223f68e8f4b31ee0a8ca"}\n{"t":"commit","room":"a","height":72,"writer":"e44502a20f79e1cc0b9063e00b7d5271/9e0bc86c74b80df6834e18f835eab70f/25","code":{"changed":true,"seats":["human"],"base":null},"cs":["e44502a20f79e1cc0b9063e00b7d5271/human/30 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"e44502a20f79e1cc0b9063e00b7d5271/human/30":["src/checkout.ts"]},"ops":[],"held":[],"live":"d5dd66d21ea176d4c1177e4710f770b4d45fd63c"}\n{"t":"commit","room":"a","height":73,"writer":"c349e764bcf2b0a365a0c6e7aa1e5612/8af98238c4a99738954093f8172c9e67/35","code":{"changed":true,"seats":["human"],"base":null},"cs":["c349e764bcf2b0a365a0c6e7aa1e5612/human/28 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"c349e764bcf2b0a365a0c6e7aa1e5612/human/28":["src/price.ts"]},"ops":[],"held":[],"live":"aa4cbbad86c13014e674af4820f0e6b248c8b2cf"}\n{"t":"commit","room":"a","height":74,"writer":"e44502a20f79e1cc0b9063e00b7d5271/9e0bc86c74b80df6834e18f835eab70f/26","code":{"changed":true,"seats":["human"],"base":null},"cs":["e44502a20f79e1cc0b9063e00b7d5271/human/31 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"e44502a20f79e1cc0b9063e00b7d5271/human/31":["test/price.test.ts"]},"ops":[],"held":[],"live":"4fdc9615879910bdf279c7e638e5d8fdbd47b19b"}\n{"t":"commit","room":"a","height":75,"writer":"c349e764bcf2b0a365a0c6e7aa1e5612/8af98238c4a99738954093f8172c9e67/36","code":{"changed":true,"seats":["human"],"base":null},"cs":["c349e764bcf2b0a365a0c6e7aa1e5612/human/29 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"c349e764bcf2b0a365a0c6e7aa1e5612/human/29":["src/ui/cart_view.tsx"]},"ops":[],"held":[],"live":"02ac5bef709dad41e67ef361b6a19573a59a848d"}\n{"t":"commit","room":"a","height":76,"writer":"e44502a20f79e1cc0b9063e00b7d5271/9e0bc86c74b80df6834e18f835eab70f/27","code":{"changed":true,"seats":["human"],"base":null},"cs":["e44502a20f79e1cc0b9063e00b7d5271/human/32 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"e44502a20f79e1cc0b9063e00b7d5271/human/32":["src/ui/button.tsx"]},"ops":[],"held":[],"live":"07dbfe68d058419d525ae3aa1ef4118d0e691fe0"}\n{"t":"commit","room":"a","height":77,"writer":"c349e764bcf2b0a365a0c6e7aa1e5612/8af98238c4a99738954093f8172c9e67/37","code":{"changed":true,"seats":["human"],"base":null},"cs":["c349e764bcf2b0a365a0c6e7aa1e5612/human/30 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"c349e764bcf2b0a365a0c6e7aa1e5612/human/30":["test/cart.test.ts"]},"ops":[],"held":[],"live":"0e12a40991f76868523ccb2a3a145bb24d2a22ca"}\n{"t":"commit","room":"a","height":78,"writer":"e44502a20f79e1cc0b9063e00b7d5271/9e0bc86c74b80df6834e18f835eab70f/28","code":{"changed":true,"seats":["human"],"base":null},"cs":["e44502a20f79e1cc0b9063e00b7d5271/human/33 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"e44502a20f79e1cc0b9063e00b7d5271/human/33":["src/cart.ts"]},"ops":[],"held":[],"live":"c93e7e331d1aaf04849f8b38a3fa5b8044b19833"}\n{"t":"commit","room":"a","height":79,"writer":"c349e764bcf2b0a365a0c6e7aa1e5612/8af98238c4a99738954093f8172c9e67/38","code":{"changed":true,"seats":["human"],"base":null},"cs":["c349e764bcf2b0a365a0c6e7aa1e5612/human/31 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"c349e764bcf2b0a365a0c6e7aa1e5612/human/31":["README.md"]},"ops":[],"held":[],"live":"38aab004f7350414ca0e18c9b75305cf07e2588c"}\n{"t":"commit","room":"a","height":80,"writer":"e44502a20f79e1cc0b9063e00b7d5271/9e0bc86c74b80df6834e18f835eab70f/29","code":{"changed":true,"seats":["human"],"base":null},"cs":["e44502a20f79e1cc0b9063e00b7d5271/human/34 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"e44502a20f79e1cc0b9063e00b7d5271/human/34":["src/checkout.ts"]},"ops":[],"held":[],"live":"60a323191468d5e0ab7257752e0a68b5b105a297"}\n{"t":"commit","room":"a","height":81,"writer":"c349e764bcf2b0a365a0c6e7aa1e5612/8af98238c4a99738954093f8172c9e67/39","code":{"changed":true,"seats":["human"],"base":null},"cs":["c349e764bcf2b0a365a0c6e7aa1e5612/human/32 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"c349e764bcf2b0a365a0c6e7aa1e5612/human/32":["src/cart.ts"]},"ops":[],"held":[],"live":"dc7023aa41c3d5b7fe2338e9e3da1da0363b00d8"}\n{"t":"commit","room":"a","height":82,"writer":"e44502a20f79e1cc0b9063e00b7d5271/9e0bc86c74b80df6834e18f835eab70f/30","code":{"changed":true,"seats":["human"],"base":null},"cs":["e44502a20f79e1cc0b9063e00b7d5271/human/35 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"e44502a20f79e1cc0b9063e00b7d5271/human/35":["test/price.test.ts"]},"ops":[],"held":[],"live":"1a90b104a87024e432b46746dff5807e9c58ffd6"}\n{"t":"commit","room":"a","height":83,"writer":"c349e764bcf2b0a365a0c6e7aa1e5612/8af98238c4a99738954093f8172c9e67/40","code":{"changed":true,"seats":["human"],"base":null},"cs":["c349e764bcf2b0a365a0c6e7aa1e5612/human/33 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"c349e764bcf2b0a365a0c6e7aa1e5612/human/33":["src/price.ts"]},"ops":[],"held":[],"live":"84b0156d94e3018022490b882ff4a49a480f4d04"}\n{"t":"commit","room":"a","height":84,"writer":"e44502a20f79e1cc0b9063e00b7d5271/9e0bc86c74b80df6834e18f835eab70f/31","code":{"changed":true,"seats":["human"],"base":null},"cs":["e44502a20f79e1cc0b9063e00b7d5271/human/36 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"e44502a20f79e1cc0b9063e00b7d5271/human/36":["src/ui/button.tsx"]},"ops":[],"held":[],"live":"33de1ee32102bc4866be5e5805afe7edd2a12714"}\n{"t":"commit","room":"a","height":85,"writer":"c349e764bcf2b0a365a0c6e7aa1e5612/8af98238c4a99738954093f8172c9e67/41","code":{"changed":true,"seats":["human"],"base":null},"cs":["c349e764bcf2b0a365a0c6e7aa1e5612/human/34 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"c349e764bcf2b0a365a0c6e7aa1e5612/human/34":["src/ui/cart_view.tsx"]},"ops":[],"held":[],"live":"c3bc6a87af717e6574c457fc89b3c249f1696914"}\n{"t":"commit","room":"a","height":86,"writer":"e44502a20f79e1cc0b9063e00b7d5271/9e0bc86c74b80df6834e18f835eab70f/32","code":{"changed":true,"seats":["human"],"base":null},"cs":["e44502a20f79e1cc0b9063e00b7d5271/human/37 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"e44502a20f79e1cc0b9063e00b7d5271/human/37":["src/cart.ts"]},"ops":[],"held":[],"live":"509c325a8984ae6fd4d2708a67e55d1579fef268"}\n{"t":"commit","room":"a","height":87,"writer":"c349e764bcf2b0a365a0c6e7aa1e5612/8af98238c4a99738954093f8172c9e67/42","code":{"changed":true,"seats":["human"],"base":null},"cs":["c349e764bcf2b0a365a0c6e7aa1e5612/human/35 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"c349e764bcf2b0a365a0c6e7aa1e5612/human/35":["test/cart.test.ts"]},"ops":[],"held":[],"live":"d6567210c731f84443b0574369f13b8c852e008e"}\n{"t":"commit","room":"a","height":88,"writer":"e44502a20f79e1cc0b9063e00b7d5271/9e0bc86c74b80df6834e18f835eab70f/33","code":{"changed":true,"seats":["human"],"base":null},"cs":["e44502a20f79e1cc0b9063e00b7d5271/human/38 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"e44502a20f79e1cc0b9063e00b7d5271/human/38":["src/checkout.ts"]},"ops":[],"held":[],"live":"eb8b1ab3c3de80a8dca81774518e1d4fc7a2b312"}\n{"t":"commit","room":"a","height":89,"writer":"c349e764bcf2b0a365a0c6e7aa1e5612/8af98238c4a99738954093f8172c9e67/43","code":{"changed":true,"seats":["human"],"base":null},"cs":["c349e764bcf2b0a365a0c6e7aa1e5612/human/36 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"c349e764bcf2b0a365a0c6e7aa1e5612/human/36":["README.md"]},"ops":[],"held":[],"live":"cf2971c2b3667f54fe59d01c9b03093c17376ee0"}\n{"t":"commit","room":"a","height":90,"writer":"e44502a20f79e1cc0b9063e00b7d5271/9e0bc86c74b80df6834e18f835eab70f/34","code":{"changed":true,"seats":["human"],"base":null},"cs":["e44502a20f79e1cc0b9063e00b7d5271/human/39 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"e44502a20f79e1cc0b9063e00b7d5271/human/39":["test/price.test.ts"]},"ops":[],"held":[],"live":"03c2d5239c2e62ae2cd28598a38d8631b3228d86"}\n{"t":"commit","room":"a","height":91,"writer":"c349e764bcf2b0a365a0c6e7aa1e5612/8af98238c4a99738954093f8172c9e67/44","code":{"changed":true,"seats":["human"],"base":null},"cs":["c349e764bcf2b0a365a0c6e7aa1e5612/human/37 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"c349e764bcf2b0a365a0c6e7aa1e5612/human/37":["src/cart.ts"]},"ops":[],"held":[],"live":"38d0fd5948dfb30382dac860455e29c7c7e78405"}\n{"t":"commit","room":"a","height":92,"writer":"e44502a20f79e1cc0b9063e00b7d5271/9e0bc86c74b80df6834e18f835eab70f/35","code":{"changed":true,"seats":["human"],"base":null},"cs":["e44502a20f79e1cc0b9063e00b7d5271/human/40 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"e44502a20f79e1cc0b9063e00b7d5271/human/40":["src/ui/button.tsx"]},"ops":[],"held":[],"live":"e6aa08aa9be04ebc9d8d576747ee27c79737706b"}\n{"t":"commit","room":"a","height":93,"writer":"c349e764bcf2b0a365a0c6e7aa1e5612/8af98238c4a99738954093f8172c9e67/45","code":{"changed":true,"seats":["human"],"base":null},"cs":["c349e764bcf2b0a365a0c6e7aa1e5612/human/38 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"c349e764bcf2b0a365a0c6e7aa1e5612/human/38":["src/price.ts"]},"ops":[],"held":[],"live":"7ede7744985de00f7b53728bf0a5de9aa3eb5b85"}\n{"t":"commit","room":"a","height":94,"writer":"e44502a20f79e1cc0b9063e00b7d5271/9e0bc86c74b80df6834e18f835eab70f/36","code":{"changed":true,"seats":["human"],"base":null},"cs":["e44502a20f79e1cc0b9063e00b7d5271/human/41 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"e44502a20f79e1cc0b9063e00b7d5271/human/41":["src/cart.ts"]},"ops":[],"held":[],"live":"6d3fdbcc45c720b01790307c8bd9c83ba4f5df6c"}\n{"t":"commit","room":"a","height":95,"writer":"c349e764bcf2b0a365a0c6e7aa1e5612/8af98238c4a99738954093f8172c9e67/46","code":{"changed":true,"seats":["human"],"base":null},"cs":["c349e764bcf2b0a365a0c6e7aa1e5612/human/39 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"c349e764bcf2b0a365a0c6e7aa1e5612/human/39":["src/ui/cart_view.tsx"]},"ops":[],"held":[],"live":"421e05ca2561c70617a09ce5bbff49916d6a59c4"}\n{"t":"commit","room":"a","height":96,"writer":"e44502a20f79e1cc0b9063e00b7d5271/9e0bc86c74b80df6834e18f835eab70f/37","code":{"changed":true,"seats":["human"],"base":null},"cs":["e44502a20f79e1cc0b9063e00b7d5271/human/42 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"e44502a20f79e1cc0b9063e00b7d5271/human/42":["src/checkout.ts"]},"ops":[],"held":[],"live":"f638a219772a8aa446e5c837e911b42af7906c44"}\n{"t":"commit","room":"a","height":97,"writer":"c349e764bcf2b0a365a0c6e7aa1e5612/8af98238c4a99738954093f8172c9e67/47","code":{"changed":true,"seats":["human"],"base":null},"cs":["c349e764bcf2b0a365a0c6e7aa1e5612/human/40 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"c349e764bcf2b0a365a0c6e7aa1e5612/human/40":["test/cart.test.ts"]},"ops":[],"held":[],"live":"b6df58ea6f66a58546ad5e0ab613580bdae146e8"}\n{"t":"commit","room":"a","height":98,"writer":"e44502a20f79e1cc0b9063e00b7d5271/9e0bc86c74b80df6834e18f835eab70f/38","code":{"changed":true,"seats":["human"],"base":null},"cs":["e44502a20f79e1cc0b9063e00b7d5271/human/43 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"e44502a20f79e1cc0b9063e00b7d5271/human/43":["test/price.test.ts"]},"ops":[],"held":[],"live":"1f252fa2f2ec5724830194f4ab23e130655a774c"}\n{"t":"commit","room":"a","height":99,"writer":"c349e764bcf2b0a365a0c6e7aa1e5612/8af98238c4a99738954093f8172c9e67/48","code":{"changed":true,"seats":["human"],"base":null},"cs":["c349e764bcf2b0a365a0c6e7aa1e5612/human/41 state=closed seq=0 origin=human checks=skipped paths=1"],"csPaths":{"c349e764bcf2b0a365a0c6e7aa1e5612/human/41":["README.md"]},"ops":[],"held":[],"live":"2881e205d017fe39692759c293e02965e8ba19f2"}\n{"t":"caption","room":"a","height":0,"code":"UI_VIZ_DEMO_CAPTION_1"}\n{"t":"caption","room":"a","height":1,"code":"UI_VIZ_DEMO_CAPTION_2"}\n{"t":"caption","room":"a","height":3,"code":"UI_VIZ_DEMO_CAPTION_3"}\n{"t":"caption","room":"a","height":11,"code":"UI_VIZ_DEMO_CAPTION_4"}\n{"t":"caption","room":"a","height":94,"code":"UI_VIZ_DEMO_CAPTION_5"}\n';

// src/viz/assets.ts
var VIZ_ASSETS = Object.freeze({ appJs: app_default, appCss: app_default2, bundledDemo: demo_default });

// src/viz/main.ts
import { createHash as createHash7 } from "node:crypto";
import { posix as posix5, win32 as win327 } from "node:path";
import { fileURLToPath } from "node:url";

// src/git/version.ts
var GIT_FLOOR = Object.freeze({ major: 2, minor: 43, patch: 0, raw: "2.43.0" });
var PREFIX = "git version ";
var NUMBERS = /^(\d+)\.(\d+)(?:\.(\d+))?/;
function parseGitVersion(stdout) {
  const firstLine = (stdout.replace(/^\uFEFF/, "").trimStart().split(/\r?\n/)[0] ?? "").trim();
  if (!firstLine.startsWith(PREFIX)) {
    throw new Error(`parseGitVersion: unexpected output ${JSON.stringify(firstLine.slice(0, 80))}`);
  }
  const raw = firstLine.slice(PREFIX.length).trim();
  const m = NUMBERS.exec(raw);
  if (m === null || m[1] === void 0 || m[2] === void 0) {
    throw new Error(`parseGitVersion: no version number in ${JSON.stringify(raw.slice(0, 80))}`);
  }
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: m[3] === void 0 ? 0 : Number(m[3]),
    raw
  };
}
function meetsFloor(v) {
  if (v.major !== GIT_FLOOR.major) return v.major > GIT_FLOOR.major;
  if (v.minor !== GIT_FLOOR.minor) return v.minor > GIT_FLOOR.minor;
  return v.patch >= GIT_FLOOR.patch;
}

// src/text/sanitize.ts
var LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
var LINE_BREAK = /\r\n|[\r\n\u{85}\u{2028}\u{2029}]/gu;
var STRIPPED = /(?!\n)[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u{E0000}-\u{E007F}]/gu;
var ESCAPE_INTRODUCER = /[\u{1B}\u{90}\u{98}\u{9B}\u{9D}\u{9E}\u{9F}]/u;
var COMMAND_TOKENS = /^(?:\s*\/\S*)+\s*/u;
var BARE_SCHEMES = "javascript|vbscript|data|blob|file|mailto";
var URL_BARE = new RegExp(String.raw`(?<![A-Za-z0-9])(?:${BARE_SCHEMES}):\S*`, "giu");
var URL_SCHEME = /(?<![A-Za-z0-9+.-])[A-Za-z0-9+.-]*:\/\/\S*/gu;
var DASH_RUN = /[-\u{2010}-\u{2015}\u{2212}\u{FE58}\u{FE63}\u{FF0D}]{3,}/gu;
var LINK_REMOVED = "[link removed]";
var FULLWIDTH_LT = "＜";
var FULLWIDTH_GT = "＞";
var EM_DASH = "—";
var ESC = 27;
var BEL = 7;
var C1_ST = 156;
function skipCsi(s, j) {
  while (j < s.length && s.charCodeAt(j) >= 48 && s.charCodeAt(j) <= 63) j++;
  while (j < s.length && s.charCodeAt(j) >= 32 && s.charCodeAt(j) <= 47) j++;
  if (j < s.length && s.charCodeAt(j) >= 64 && s.charCodeAt(j) <= 126) j++;
  return j;
}
function skipString(s, j) {
  while (j < s.length) {
    const c = s.charCodeAt(j);
    if (c === BEL || c === C1_ST) return j + 1;
    if (c === ESC) return s.charCodeAt(j + 1) === 92 ? j + 2 : j;
    j++;
  }
  return j;
}
function stripEscapes(s) {
  if (!ESCAPE_INTRODUCER.test(s)) return s;
  const parts = [];
  let start = 0;
  let i = 0;
  while (i < s.length) {
    const c = s.charCodeAt(i);
    let next = -1;
    if (c === ESC) {
      const d = s.charCodeAt(i + 1);
      if (d === 91) next = skipCsi(s, i + 2);
      else if (d === 93 || d === 80 || d === 88 || d === 94 || d === 95) next = skipString(s, i + 2);
      else {
        let j = i + 1;
        while (j < s.length && s.charCodeAt(j) >= 32 && s.charCodeAt(j) <= 47) j++;
        next = j < s.length && s.charCodeAt(j) >= 48 && s.charCodeAt(j) <= 126 ? j + 1 : i + 1;
      }
    } else if (c === 155) next = skipCsi(s, i + 1);
    else if (c === 157 || c === 144 || c === 152 || c === 158 || c === 159) next = skipString(s, i + 1);
    if (next < 0) {
      i++;
      continue;
    }
    parts.push(s.slice(start, i));
    i = next;
    start = next;
  }
  parts.push(s.slice(start));
  return parts.join("");
}
function sanitize(text, channel) {
  let s = stripEscapes(text.replace(LONE_SURROGATE, ""));
  s = s.replace(LINE_BREAK, "\n").replace(STRIPPED, "").normalize("NFC");
  const sep = channel === "claude" ? "\n" : channel === "notification" || channel === "viz" ? " " : "";
  s = s.split("\n").map((line) => line.replace(COMMAND_TOKENS, "")).join(sep);
  s = s.normalize("NFC");
  s = s.replace(/</g, FULLWIDTH_LT).replace(/>/g, FULLWIDTH_GT);
  s = s.replace(URL_BARE, LINK_REMOVED).replace(URL_SCHEME, LINK_REMOVED);
  if (channel === "notification" || channel === "viz") s = s.replace(DASH_RUN, EM_DASH);
  return s;
}
var VIZ_CAPS = Object.freeze({
  name: 20,
  label: 80,
  path: 80,
  note: 280,
  branch: 80,
  room: 40,
  card: 400,
  tooltip: 200,
  plaque: 16,
  caption: 120,
  version: 20
});
var NAME_RAW_MAX = 64;
var VIZ_RAW_UNITS = Object.freeze(
  Object.fromEntries(Object.keys(VIZ_CAPS).map((k) => [k, k === "name" ? NAME_RAW_MAX : 4 * VIZ_CAPS[k]]))
);
var MARKS_PER_GRAPHEME_MAX = 4;
var MIDDLE = /* @__PURE__ */ new Set(["path", "plaque", "label"]);
var BARE_SCHEME_START = new RegExp(String.raw`^(?:${BARE_SCHEMES}):`, "iu");
var ELLIPSIS = "…";
var SEGMENTER = new Intl.Segmenter("en", { granularity: "grapheme" });
var MARK = new RegExp("\\p{M}", "u");
function trimMarksOnce(text) {
  let changed = false;
  const parts = [];
  for (const { segment } of SEGMENTER.segment(text)) {
    if (segment.length <= MARKS_PER_GRAPHEME_MAX) {
      parts.push(segment);
      continue;
    }
    let marks = 0;
    let kept = "";
    for (const cp of segment) {
      if (MARK.test(cp) && ++marks > MARKS_PER_GRAPHEME_MAX) {
        changed = true;
        continue;
      }
      kept += cp;
    }
    parts.push(kept);
  }
  return changed ? parts.join("") : null;
}
function trimMarks(text) {
  if (!MARK.test(text)) return text;
  let t = text;
  for (let next = trimMarksOnce(t); next !== null; next = trimMarksOnce(t)) t = next;
  return t;
}
function fit(gs, from, step2, maxG, maxU) {
  let n = 0;
  let units = 0;
  for (let i = from; i >= 0 && i < gs.length && n < maxG; i += step2) {
    const len = gs[i].length;
    if (units + len > maxU) break;
    units += len;
    n += 1;
  }
  return { n, units };
}
function cap(text, kind) {
  const maxG = VIZ_CAPS[kind];
  const maxU = VIZ_RAW_UNITS[kind];
  const t = trimMarks(text);
  if (t.length <= maxG) return t;
  const gs = Array.from(SEGMENTER.segment(t), (x) => x.segment);
  if (gs.length <= maxG && t.length <= maxU) return t;
  const contentG = maxG - 1;
  const contentU = maxU - 1;
  if (!MIDDLE.has(kind)) return gs.slice(0, fit(gs, 0, 1, contentG, contentU).n).join("") + ELLIPSIS;
  const front = fit(gs, 0, 1, Math.floor(contentG / 2), Math.floor(contentU / 2));
  const back = fit(gs, gs.length - 1, -1, contentG - front.n, contentU - front.units);
  let from = gs.length - back.n;
  while (from < gs.length && BARE_SCHEME_START.test(gs.slice(from).join(""))) from += 1;
  return gs.slice(0, front.n).join("") + ELLIPSIS + gs.slice(from).join("");
}

// src/i18n/render.ts
var LANGS = Object.freeze(["en", "ko", "zh-CN", "ja", "fr", "es"]);
var CHANNEL_CAPS = Object.freeze({
  terminal: null,
  slash: 4e3,
  systemMessage: 1050,
  notification: 120,
  json: null,
  log: null,
  viz: 400
});
var PARAM_TYPES = /* @__PURE__ */ new Set(["name", "path", "label", "id", "n", "dur", "cmd", "reason", "note", "code", "text", "url"]);
var CODE_RE = /^[A-Z][A-Z0-9_]{2,47}$/;
var NOT_A_REASON = ["UI_", "RF_", "SEC_", "VIZ_", "PH_", "SS_", "START_"];
var SEGMENTER2 = new Intl.Segmenter("en", { granularity: "grapheme" });
var registry = /* @__PURE__ */ new Map();
var reasonRegistry = /* @__PURE__ */ new Set();
var own = (o, key) => Object.prototype.hasOwnProperty.call(o, key) ? o[key] : void 0;
function validEntry(e) {
  if (typeof e !== "object" || e === null || typeof e.text !== "string") return false;
  const entry = e;
  if (entry.params !== void 0 && (typeof entry.params !== "object" || entry.params === null || !Object.values(entry.params).every((t) => typeof t === "string" && PARAM_TYPES.has(t)))) return false;
  if (entry.plural !== void 0 && typeof entry.plural !== "string") return false;
  if (entry.forms !== void 0 && (typeof entry.forms !== "object" || entry.forms === null || !Object.values(entry.forms).every((f) => typeof f === "string"))) return false;
  return true;
}
function entryKey(e) {
  const sortedPairs = (o) => o === void 0 ? null : Object.entries(o).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  return JSON.stringify([e.text, sortedPairs(e.params), e.plural ?? null, sortedPairs(e.forms)]);
}
function copyEntry(e) {
  const c = { text: e.text };
  if (e.params !== void 0) c.params = Object.freeze({ ...e.params });
  if (e.plural !== void 0) c.plural = e.plural;
  if (e.forms !== void 0) c.forms = Object.freeze({ ...e.forms });
  return Object.freeze(c);
}
function registerCatalog(lang, entries) {
  if (!LANGS.includes(lang)) throw new Error(`registerCatalog: unknown language ${String(lang)}`);
  const current = registry.get(lang) ?? /* @__PURE__ */ new Map();
  const add2 = /* @__PURE__ */ new Map();
  for (const code of Object.keys(entries)) {
    const e = own(entries, code);
    if (!CODE_RE.test(code) || !validEntry(e)) throw new Error(`registerCatalog: ${lang} ${code} is not a code with a catalog entry`);
    const prev = current.get(code) ?? add2.get(code);
    if (prev !== void 0 && entryKey(prev) !== entryKey(e)) throw new Error(`registerCatalog: ${lang} ${code} is already registered with another entry`);
    if (prev === void 0) add2.set(code, copyEntry(e));
  }
  for (const [code, e] of add2) current.set(code, e);
  registry.set(lang, current);
}
function registerReasonCodes(codes) {
  const list = [...codes];
  for (const code of list) {
    if (typeof code !== "string" || !CODE_RE.test(code) || NOT_A_REASON.some((p) => code.startsWith(p))) {
      throw new Error(`registerReasonCodes: ${String(code)} cannot be a reason code`);
    }
  }
  for (const code of list) reasonRegistry.add(code);
}

// src/ports/clock.ts
import { performance } from "node:perf_hooks";
import { setTimeout as delay } from "node:timers/promises";
var realClock = {
  monoMs: () => performance.now(),
  wallMs: () => Date.now(),
  sleep: async (ms) => {
    await delay(Math.max(0, ms));
  }
};
function machineMonoMs() {
  return Number(process.hrtime.bigint() / 1000n) / 1e3;
}
function anchorNow(clock) {
  return Object.freeze({ mono: clock.monoMs(), wall: clock.wallMs() });
}
function elapsedMono(clock, a) {
  return Math.max(0, clock.monoMs() - a.mono);
}
function ownStaleness(clock, a) {
  return Math.max(clock.wallMs() - a.wall, elapsedMono(clock, a));
}

// src/ports/fs.ts
import { lstatSync, promises as fsp, readFileSync, realpathSync } from "node:fs";
function hasCode(e, code) {
  return typeof e === "object" && e !== null && e.code === code;
}
function byCodeUnit(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}
var realFs = {
  // One open + whole-file read + close. On Windows libuv opens with share-all
  // (read|write|delete), so an editor's save is never blocked by a held handle
  // beyond this single call (glossary §26.1 W1, W3).
  async readFile(p) {
    return fsp.readFile(p);
  },
  async writeFile(p, data) {
    if (!Buffer.isBuffer(data)) {
      throw new TypeError(`Fs.writeFile requires a Buffer (got ${typeof data}) for ${p}`);
    }
    await fsp.writeFile(p, data);
  },
  async rename(from, to) {
    await fsp.rename(from, to);
  },
  async link(existing, newPath) {
    await fsp.link(existing, newPath);
  },
  async unlink(p) {
    await fsp.unlink(p);
  },
  async stat(p) {
    try {
      const s = await fsp.stat(p);
      return { size: s.size, mtimeMs: s.mtimeMs, isFile: s.isFile(), isDirectory: s.isDirectory() };
    } catch (e) {
      if (hasCode(e, "ENOENT")) return null;
      throw e;
    }
  },
  async mkdirp(p, mode) {
    await fsp.mkdir(p, mode === void 0 ? { recursive: true } : { recursive: true, mode });
  },
  async lstat(p) {
    try {
      const s = await fsp.lstat(p, { bigint: true });
      return {
        size: Number(s.size),
        mtimeNs: s.mtimeNs,
        ino: s.ino,
        dev: s.dev,
        mode: Number(s.mode),
        isFile: s.isFile(),
        isDirectory: s.isDirectory(),
        isSymbolicLink: s.isSymbolicLink(),
        uid: Number(s.uid),
        ctimeNs: s.ctimeNs
      };
    } catch (e) {
      if (hasCode(e, "ENOENT") || hasCode(e, "ENOTDIR")) return null;
      throw e;
    }
  },
  async writeFileExclusive(p, data, mode) {
    if (!Buffer.isBuffer(data)) {
      throw new TypeError(`Fs.writeFileExclusive requires a Buffer (got ${typeof data}) for ${p}`);
    }
    const h = await fsp.open(p, "wx", mode);
    try {
      await h.writeFile(data);
      await h.sync();
    } finally {
      await h.close();
    }
  },
  async rmdir(p) {
    await fsp.rmdir(p);
  },
  async appendFile(p, data) {
    if (!Buffer.isBuffer(data)) {
      throw new TypeError(`Fs.appendFile requires a Buffer (got ${typeof data}) for ${p}`);
    }
    await fsp.appendFile(p, data);
  },
  async realpath(p) {
    return fsp.realpath(p);
  },
  async freeBytes(dir) {
    try {
      const s = await fsp.statfs(dir);
      return Number(s.bavail) * Number(s.bsize);
    } catch (e) {
      if (typeof e === "object" && e !== null && e.code === "ERR_FEATURE_UNAVAILABLE_ON_PLATFORM") {
        return null;
      }
      throw e;
    }
  },
  async chmod(p, mode) {
    await fsp.chmod(p, mode);
  },
  async readdir(p) {
    const names = await fsp.readdir(p);
    return names.sort(byCodeUnit);
  },
  async rmrf(p) {
    await fsp.rm(p, { recursive: true, force: true, maxRetries: 3 });
  }
};
var realRootProbe = {
  realpathNative: (p) => realpathSync.native(p),
  exists: (p) => {
    try {
      return lstatSync(p, { throwIfNoEntry: false }) !== void 0;
    } catch {
      return false;
    }
  },
  readText: (p) => {
    try {
      return readFileSync(p, "utf8");
    } catch {
      return null;
    }
  },
  isDir: (p) => {
    try {
      return lstatSync(p, { throwIfNoEntry: false })?.isDirectory() === true;
    } catch {
      return false;
    }
  }
};

// src/ports/random.ts
import { createHash, randomBytes } from "node:crypto";
function checkCount(n) {
  if (!Number.isSafeInteger(n) || n < 0) throw new RangeError(`Random.bytes: n must be an integer >= 0, got ${n}`);
}
var realRandom = {
  bytes(n) {
    checkCount(n);
    return new Uint8Array(randomBytes(n));
  }
};
function randomHex(r, nBytes) {
  return Buffer.from(r.bytes(nBytes)).toString("hex");
}
var ULID_TIME_MAX = 2 ** 48 - 1;

// src/data/pluginDataDir.ts
import { dirname, posix, win32 } from "node:path";
var pathOf = (platform) => platform === "win32" ? win32 : posix;
function withoutTrailingSeparator(p, platform) {
  const min = platform === "win32" && /^[A-Za-z]:[\\/]/.test(p) ? 3 : 1;
  let end = p.length;
  while (end > min && (p[end - 1] === "/" || platform === "win32" && p[end - 1] === "\\")) end -= 1;
  return p.slice(0, end);
}

// src/sec/sddl.ts
var BUILTIN_ADMINISTRATORS = "S-1-5-32-544";
var LOCAL_SYSTEM = "S-1-5-18";
var ALLOWED_SYSTEM_SIDS = [LOCAL_SYSTEM, BUILTIN_ADMINISTRATORS];
var SID_RE = /^S-1-[0-9]+(?:-[0-9]+)+$/;
var ALIAS_RE = /^[A-Z]{2}$/;
var ALIASES = {
  SY: LOCAL_SYSTEM,
  BA: BUILTIN_ADMINISTRATORS,
  WD: "S-1-1-0",
  AU: "S-1-5-11",
  BU: "S-1-5-32-545",
  BG: "S-1-5-32-546",
  IU: "S-1-5-4",
  NU: "S-1-5-2",
  AN: "S-1-5-7",
  LS: "S-1-5-19",
  NS: "S-1-5-20",
  CO: "S-1-3-0",
  CG: "S-1-3-1",
  OW: "S-1-3-4"
};
var CREATOR_OWNER = "S-1-3-0";
var OWNER_RIGHTS = "S-1-3-4";
var ACE_FLAG_RE = /^(?:CI|OI|NP|IO|ID|SA|FA|TP|CR)*$/;
var RIGHTS_RE = /^(?:0[xX][0-9A-Fa-f]+|[0-9]+|(?:[A-Z]{2})+)$/;
var SID_TOKEN_RE = /^(?:S-1-[0-9]+(?:-[0-9]+)+|[A-Z]{2})/;
var ACL_FLAGS_RE = /^(?:NO_ACCESS_CONTROL|AI|AR|P)*/;
function sidOf(token) {
  if (SID_RE.test(token)) return token;
  if (ALIAS_RE.test(token)) return ALIASES[token] ?? token;
  return null;
}
function sections(sddl) {
  const out = {};
  const seen = /* @__PURE__ */ new Set();
  let i = 0;
  while (i < sddl.length) {
    const tag = sddl[i];
    if (!"OGDS".includes(tag) || sddl[i + 1] !== ":" || seen.has(tag)) return null;
    seen.add(tag);
    i += 2;
    if (tag === "O" || tag === "G") {
      const m = SID_TOKEN_RE.exec(sddl.slice(i));
      if (m === null) return null;
      if (tag === "O") out.owner = m[0];
      else out.group = m[0];
      i += m[0].length;
      continue;
    }
    const flags = ACL_FLAGS_RE.exec(sddl.slice(i))[0];
    i += flags.length;
    const aces = [];
    while (sddl[i] === "(") {
      let depth = 0;
      let j = i;
      for (; j < sddl.length; j += 1) {
        if (sddl[j] === "(") depth += 1;
        else if (sddl[j] === ")" && --depth === 0) break;
      }
      if (j >= sddl.length) return null;
      aces.push(sddl.slice(i + 1, j));
      i = j + 1;
    }
    if (tag === "D") out.dacl = { flags, aces };
    else out.sacl = { flags, aces };
  }
  return out;
}
function parseSddlAces(sddl) {
  const s = sections(sddl);
  if (s === null || s.dacl === void 0 || s.dacl.flags.includes("NO_ACCESS_CONTROL")) return null;
  const owner = s.owner === void 0 ? null : sidOf(s.owner);
  if (s.group !== void 0 && sidOf(s.group) === null) return null;
  const aces = s.dacl.aces;
  const allow = [];
  const allowInherited = [];
  const deny = [];
  for (const ace of aces) {
    const f = ace.split(";");
    if (f.length !== 6) return null;
    const [type, aceFlags, rights, objectGuid, inheritGuid, sidToken] = f;
    if (type !== "A" && type !== "D") return null;
    if (!ACE_FLAG_RE.test(aceFlags) || aceFlags.length % 2 !== 0 || !RIGHTS_RE.test(rights) || objectGuid !== "" || inheritGuid !== "") return null;
    const sid = sidOf(sidToken);
    if (sid === null) return null;
    if (type === "D") {
      deny.push(sid);
      continue;
    }
    const flags = aceFlags.match(/../g) ?? [];
    const inheritOnly = flags.includes("IO");
    allow.push(inheritOnly && sid === CREATOR_OWNER ? "CO" : inheritOnly && sid === OWNER_RIGHTS ? "OW" : sid);
    allowInherited.push(flags.includes("ID"));
  }
  return { owner, allow, deny, allowInherited };
}
function asUser(sid, user) {
  const rid = user.slice(user.lastIndexOf("-") + 1);
  return sid === "LA" && rid === "500" || sid === "LG" && rid === "501" ? user : sid;
}
function ownerOk(owner, user) {
  const o = asUser(owner, user);
  return o === user || o === BUILTIN_ADMINISTRATORS;
}
var admittedSids = (user) => /* @__PURE__ */ new Set([user, ...ALLOWED_SYSTEM_SIDS, "CO", "OW"]);
function sddlUserOnly(s, userSid2) {
  const user = userSid2.toUpperCase();
  if (!ownerOk(s.owner, user)) return false;
  const allow = s.allow.map((sid) => asUser(sid, user));
  if (!allow.includes(user)) return false;
  const admitted = admittedSids(user);
  return allow.every((sid) => sid !== null && admitted.has(sid));
}

// src/viz/cli/stderrFile.ts
var VIEWER_STDERR_FILE = "viz-stderr.txt";

// src/viz/cli/dataDir.ts
var refuse = (why) => ({ ok: false, why });
async function verifyDataDir(dirName, o) {
  try {
    const dir = withoutTrailingSeparator(dirName, o.platform);
    let st = await o.fs.lstat(dir);
    let created = false;
    if (st === null) {
      if (!o.create) return refuse("not_dir");
      await o.fs.mkdirp(dir, 448);
      st = await o.fs.lstat(dir);
      if (st === null) return refuse("probe_failed");
      created = true;
    }
    if (st.isSymbolicLink) return refuse("symlink");
    if (!st.isDirectory) return refuse("not_dir");
    if (o.platform === "win32") {
      const first = st;
      const protectDir = o.create ? o.probe.protectDir?.bind(o.probe) : void 0;
      const guarded = async (run) => {
        const before = await changedSince(o.fs, dir, first);
        if (before !== null) return before;
        await run(dir);
        return changedSince(o.fs, dir, first);
      };
      if (created && protectDir !== void 0) {
        const moved = await guarded(protectDir);
        if (moved !== null) return moved;
      }
      let r = await windowsVerdict(dir, o.probe);
      if (r.repairable && protectDir !== void 0) {
        if (!await onlyViewerFiles(o.fs, dir, o.platform)) return r.verdict;
        const moved = await guarded(protectDir);
        if (moved !== null) return moved;
        if (!await onlyViewerFiles(o.fs, dir, o.platform)) return r.verdict;
        r = await windowsVerdict(dir, o.probe);
      }
      if (!r.verdict.ok) return r.verdict;
      return await changedSince(o.fs, dir, first) ?? r.verdict;
    }
    const p = await o.probe.posix(dir);
    if (p === null) return refuse("probe_failed");
    if (p.isSymlink) return refuse("symlink");
    if (!p.isDir) return refuse("not_dir");
    const euid = o.probe.euid();
    if (euid === null) return refuse("probe_failed");
    if (p.uid !== euid) return refuse("owner");
    return (p.mode & 63) === 0 ? { ok: true } : refuse("mode");
  } catch {
    return refuse("probe_failed");
  }
}
async function changedSince(fs, dir, first) {
  const now = await fs.lstat(dir);
  if (now === null) return refuse("not_dir");
  if (now.isSymbolicLink) return refuse("symlink");
  if (!now.isDirectory) return refuse("not_dir");
  return now.dev === first.dev && now.ino === first.ino ? null : refuse("probe_failed");
}
var LOG_DIR = "log";
var PROBE_RECORD = "probe.json";
var isJsonl = (name) => name.endsWith(".jsonl");
async function onlyViewerFiles(fs, dir, platform) {
  const P = pathOf(platform);
  const regularFile = async (p) => {
    const s = await fs.lstat(p);
    return s !== null && s.isFile && !s.isSymbolicLink;
  };
  for (const name of await fs.readdir(dir)) {
    const p = P.join(dir, name);
    if (name === LOG_DIR) {
      const s = await fs.lstat(p);
      if (s === null || s.isSymbolicLink || !s.isDirectory) return false;
      for (const inner of await fs.readdir(p)) {
        if (!(isJsonl(inner) || inner === VIEWER_STDERR_FILE) || !await regularFile(P.join(p, inner))) return false;
      }
      continue;
    }
    if (!(isJsonl(name) || name === PROBE_RECORD) || !await regularFile(p)) return false;
  }
  return true;
}
async function windowsVerdict(dir, probe) {
  const fail2 = (why, repairable = false) => ({ verdict: refuse(why), repairable });
  const acl = await probe.windows(dir);
  if (acl === null) return fail2("probe_failed");
  const s = parseSddlAces(acl.sddl);
  if (s === null) return fail2("acl");
  const user = acl.userSid.toUpperCase();
  if (!ownerOk(s.owner, user)) return fail2("owner");
  if (sddlUserOnly(s, user)) return { verdict: { ok: true }, repairable: false };
  const admitted = admittedSids(user);
  const explicitAdmitted = s.allow.every((sid, i) => s.allowInherited[i] === true || admitted.has(asUser(sid, user) ?? ""));
  return fail2("acl", explicitAdmitted && s.allowInherited.includes(true));
}

// src/viz/cli/ownerProbe.ts
import { spawn } from "node:child_process";
import { lstat } from "node:fs/promises";
import { win32 as win322 } from "node:path";

// src/viz/cli/paths.ts
var SEPARATORS = "\\/";
function isUncOrDevice(p) {
  if (p.length >= 2 && SEPARATORS.includes(p[0]) && SEPARATORS.includes(p[1])) return true;
  return p === "/dev" || p.startsWith("/dev/");
}

// src/viz/cli/ownerProbe.ts
var RUN_TIMEOUT_MS = 1e4;
var RUN_MAX_BYTES = 64 * 1024;
var SID = "S-1-[0-9]+(?:-[0-9]+)+";
var WHOAMI_LINE_RE = new RegExp(`^"[^"]*","(${SID})"\\r?\\n?$`);
var WINDOWS_ACL_COMMAND = "$ErrorActionPreference = 'Stop'; $a = Microsoft.PowerShell.Security\\Get-Acl -LiteralPath $env:COWORK_ACL_PATH; Microsoft.PowerShell.Utility\\Write-Output $a.Sddl";
function systemRoot() {
  const key = Object.keys(process.env).find((k) => k.toUpperCase() === "SYSTEMROOT");
  const v = key === void 0 ? void 0 : process.env[key];
  return v !== void 0 && /^[A-Za-z]:[\\/]/.test(v) && !isUncOrDevice(v) ? v : null;
}
function runSystem32(root, exe, args, extra = {}) {
  const system32 = win322.join(root, "System32");
  return new Promise((resolve) => {
    let settled = false;
    const chunks = [];
    let size2 = 0;
    const done = (r) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(r);
    };
    let child;
    try {
      child = spawn(win322.join(system32, ...exe), [...args], {
        shell: false,
        windowsHide: true,
        stdio: ["ignore", "pipe", "ignore"],
        cwd: system32,
        env: { SystemRoot: root, ...extra }
      });
    } catch {
      resolve(null);
      return;
    }
    const timer = setTimeout(() => {
      child.kill();
      done(null);
    }, RUN_TIMEOUT_MS);
    child.on("error", () => done(null));
    child.stdout?.on("data", (d) => {
      size2 += d.length;
      if (size2 > RUN_MAX_BYTES) {
        child.kill();
        done(null);
        return;
      }
      chunks.push(d);
    });
    child.on("close", (code) => done({ code, out: Buffer.concat(chunks).toString("utf8") }));
  });
}
async function userSid(root) {
  const r = await runSystem32(root, ["whoami.exe"], ["/user", "/fo", "csv", "/nh"]);
  if (r === null || r.code !== 0) return null;
  return WHOAMI_LINE_RE.exec(r.out)?.[1] ?? null;
}
async function windowsAcl(dir) {
  const root = systemRoot();
  if (root === null) return null;
  const [sid, acl] = await Promise.all([
    userSid(root),
    runSystem32(root, ["WindowsPowerShell", "v1.0", "powershell.exe"], ["-NoProfile", "-NonInteractive", "-Command", WINDOWS_ACL_COMMAND], { COWORK_ACL_PATH: dir })
  ]);
  if (sid === null || acl === null || acl.code !== 0) return null;
  const lines = acl.out.split(/\r?\n/).filter((l) => l !== "");
  return lines.length === 1 && lines[0].trim() === lines[0] ? { sddl: lines[0], userSid: sid } : null;
}
async function windowsProtect(dir) {
  const root = systemRoot();
  if (root === null || !/^[A-Za-z]:[\\/]/.test(dir) || isUncOrDevice(dir)) return false;
  const sid = await userSid(root);
  if (sid === null) return false;
  const r = await runSystem32(root, ["icacls.exe"], [
    dir,
    "/inheritance:r",
    "/grant:r",
    `*${sid}:(OI)(CI)F`,
    "*S-1-5-18:(OI)(CI)F",
    "*S-1-5-32-544:(OI)(CI)F",
    "/L"
  ]);
  return r !== null && r.code === 0;
}
var realOwnerProbe = {
  async posix(path2) {
    try {
      const s = await lstat(path2);
      return { uid: s.uid, mode: s.mode, isDir: s.isDirectory(), isSymlink: s.isSymbolicLink() };
    } catch {
      return null;
    }
  },
  euid: () => typeof process.geteuid === "function" ? process.geteuid() : null,
  windows: windowsAcl,
  protectDir: windowsProtect
};

// src/viz/i18n/codes.ts
var DEMO_CAPTION_CODES = Object.freeze([
  "UI_VIZ_DEMO_CAPTION_1",
  "UI_VIZ_DEMO_CAPTION_2",
  "UI_VIZ_DEMO_CAPTION_3",
  "UI_VIZ_DEMO_CAPTION_4",
  "UI_VIZ_DEMO_CAPTION_5"
]);
var PH = [
  "PH_OK",
  "PH_OFFLINE",
  "PH_PAUSED",
  "PH_FROZEN",
  "PH_NOT_COORDINATED",
  "PH_PRESUMED_ABSENT",
  "PH_LEFT",
  "PH_SLOWED"
];
var SS = ["SS_FULL", "SS_HOOK_ONLY", "SS_NO_MCP", "SS_NO_HOOKS", "SS_DEGRADED", "SS_PAUSED", "SS_PULL_MODE"];
var VIZ_CODES = Object.freeze({
  cli: Object.freeze([
    "UI_VIZ_OPENED",
    "UI_VIZ_URL",
    "UI_VIZ_OPEN_FAILED",
    "UI_VIZ_TERMINAL_ONLY",
    "RF_VIZ_START_FAILED",
    "RF_VIZ_BIND_FAILED",
    "RF_VIZ_NO_ROOMS",
    "RF_VIZ_REPO_NOT_LIVE",
    "RF_VIZ_DEMO_INVALID"
  ]),
  page: Object.freeze([
    "UI_VIZ_STOPPED",
    "UI_VIZ_LINK_EXPIRED",
    "UI_VIZ_LINK_REUSED",
    "UI_VIZ_NEED_LINK",
    "UI_VIZ_BAD_HOST",
    "UI_VIZ_NOT_FOUND",
    "UI_VIZ_NO_ROOMS",
    "UI_VIZ_ROOM_AMBIGUOUS",
    "UI_VIZ_ROOM_DOWN",
    "UI_VIZ_ROOM_GONE",
    "UI_VIZ_NO_BOARD",
    "UI_VIZ_RECONNECTING",
    "UI_VIZ_VERSION_SKEW",
    "UI_VIZ_NEWER_PROTOCOL",
    "UI_VIZ_CHECKPOINT_MISMATCH",
    "UI_VIZ_INCIDENT_FROZEN",
    "UI_VIZ_STATUS_UNREADABLE",
    "UI_VIZ_LAST_FETCH",
    "UI_VIZ_BOARD_FULL",
    "UI_VIZ_BOARD_NEAR_FULL",
    "UI_VIZ_DEMO_BANNER",
    ...DEMO_CAPTION_CODES,
    "UI_VIZ_CAUGHT_UP",
    "UI_VIZ_NEW_PILL",
    "UI_VIZ_MORE",
    "UI_VIZ_SEEN_AGO",
    "UI_VIZ_SEEN_BEFORE_OPEN"
  ]),
  scene: Object.freeze([
    "UI_VIZ_YOU",
    "UI_VIZ_LAST_SHARED_HERE",
    "UI_VIZ_HOLDING",
    "UI_VIZ_SHELF_DESK",
    "UI_VIZ_BIG_TABLE",
    "UI_VIZ_GRANT_PAUSE",
    "UI_VIZ_HOST_REFUSED",
    "UI_VIZ_LABEL_UNVERIFIED",
    "UI_VIZ_SCENE_SUMMARY",
    "UI_VIZ_SIGN_BASE_MOVE",
    "UI_VIZ_TAG_RESERVED",
    "UI_VIZ_TAG_LINES",
    "UI_VIZ_TAG_CHECKS",
    "UI_VIZ_CHIP_ASKED_AGAIN",
    "UI_VIZ_BUBBLE_GO_FIRST",
    "UI_VIZ_BADGE_VERSION",
    "UI_VIZ_BADGE_RULES",
    "UI_VIZ_BADGE_CREDIT",
    "UI_VIZ_BADGE_HEALTH",
    // rev 2.5, F32 (12 section 3.8.1): the follow header and the now card's rows
    "UI_VIZ_FOLLOWING",
    "UI_VIZ_NOW_ASKS",
    "UI_VIZ_NOW_ASKED_BY",
    "UI_VIZ_NOW_LAST_SHARED",
    "UI_VIZ_NOW_LAST_SHARED_TABLE",
    "UI_VIZ_NOW_NOTHING",
    "UI_VIZ_NOW_NOT_HERE",
    // FEAT-F32-11 (Task 19 fix round 1): the follow end offered to the announcer
    "UI_VIZ_FOLLOW_ENDED"
  ]),
  icon: Object.freeze([
    "UI_VIZ_ICON_QUEUED",
    "UI_VIZ_ICON_ASKED",
    "UI_VIZ_ICON_AWAITING_HUMAN",
    "UI_VIZ_ICON_UNDELIVERABLE",
    "UI_VIZ_ICON_ACCEPTED",
    "UI_VIZ_ICON_DECLINED",
    "UI_VIZ_ICON_LATER",
    "UI_VIZ_ICON_DAEMON",
    "UI_VIZ_ICON_WAKE"
  ]),
  card: Object.freeze([
    "UI_VIZ_CARD_ROOM_OPEN",
    "UI_VIZ_CARD_JOIN",
    "UI_VIZ_CARD_REJOIN",
    "UI_VIZ_CARD_LEAVE",
    "UI_VIZ_CARD_SEAT_START",
    "UI_VIZ_CARD_SEAT_END",
    "UI_VIZ_CARD_REQUEST",
    "UI_VIZ_CARD_ANSWER",
    "UI_VIZ_CARD_NOTE",
    "UI_VIZ_CARD_K4",
    "UI_VIZ_CARD_CONFLICT",
    "UI_VIZ_CARD_BREACH",
    "UI_VIZ_CARD_ABSENT",
    "UI_VIZ_CARD_SAVE",
    "UI_VIZ_CARD_FREEZE",
    "UI_VIZ_CARD_THAW",
    "UI_VIZ_CARD_SLOWED",
    "UI_VIZ_CARD_NONRETRYABLE",
    "UI_VIZ_CARD_BASE_MOVE",
    "UI_VIZ_CARD_BOARD_FULL",
    "UI_VIZ_CARD_VERSION",
    "UI_VIZ_CARD_RULES",
    "UI_VIZ_CARD_HEALTH",
    "UI_VIZ_CARD_PUBLISH"
  ]),
  recording: Object.freeze([
    "UI_VIZ_RECORD_NOTICE",
    "UI_VIZ_RECORD_UNSUPPORTED",
    "UI_VIZ_RECORD_CAP",
    "UI_VIZ_RECORD_SIZE",
    "UI_VIZ_RECORD_INTERRUPTED",
    "UI_VIZ_ANON_ROOM",
    "UI_VIZ_ANON_NAME_APRICOT",
    "UI_VIZ_ANON_NAME_AMBER",
    "UI_VIZ_ANON_NAME_SKY",
    "UI_VIZ_ANON_NAME_GREEN",
    "UI_VIZ_ANON_NAME_LEMON",
    "UI_VIZ_ANON_NAME_BLUE",
    "UI_VIZ_ANON_NAME_PINK",
    "UI_VIZ_ACC_BEANIE",
    "UI_VIZ_ACC_HEADPHONES",
    "UI_VIZ_ACC_SUNGLASSES",
    "UI_VIZ_ACC_SCARF",
    "UI_VIZ_ACC_SPROUT",
    "UI_VIZ_ACC_CAP",
    "UI_VIZ_ACC_BOW",
    "UI_VIZ_ACC_GLASSES"
  ]),
  control: Object.freeze([
    "UI_VIZ_CTRL_PLAY",
    "UI_VIZ_CTRL_PAUSE",
    "UI_VIZ_CTRL_LIVE",
    "UI_VIZ_CTRL_SPEED",
    "UI_VIZ_CTRL_LOAD_EARLIER",
    "UI_VIZ_CTRL_RECORD",
    "UI_VIZ_CTRL_REDUCED_MOTION",
    "UI_VIZ_CTRL_LANGUAGE",
    "UI_VIZ_CTRL_ZOOM",
    "UI_VIZ_CTRL_COARSE",
    "UI_VIZ_CTRL_ANONYMIZE",
    "UI_VIZ_FILTER_ALL",
    "UI_VIZ_FILTER_PERSON",
    "UI_VIZ_FILTER_FILE",
    "UI_VIZ_FILTER_CONVERSATION",
    "UI_VIZ_FILTER_ACTIVITY",
    "UI_VIZ_FILTER_CONFLICTS",
    "UI_VIZ_FILTER_SYSTEM",
    // rev 2.5, F32: the follow toggle; the Task 14 ruling: the rewind slider's accessible name (12 section 3.9.1)
    "UI_VIZ_CTRL_FOLLOW",
    "UI_VIZ_CTRL_POSITION"
  ]),
  log: Object.freeze([
    "SEC_VIZ_BAD_HOST",
    "SEC_VIZ_BAD_ORIGIN",
    "SEC_VIZ_BAD_TOKEN",
    "SEC_VIZ_LAUNCH_REUSED",
    "SEC_VIZ_LAUNCH_EXPIRED",
    "SEC_VIZ_METHOD",
    "SEC_VIZ_LIMIT",
    "VIZ_EXIT_IDLE",
    "VIZ_EXIT_LIFETIME",
    "VIZ_EXIT_LAUNCH_UNUSED",
    "VIZ_EXIT_LAUNCH_REUSED",
    "VIZ_EXIT_PLUGIN_REMOVED",
    "VIZ_EXIT_SIGNAL",
    // R-V67: the viewer log's own marker for lines dropped while a rotation was blocked (12 §3.10.10, the §3.11 "Log only" row).
    "VIZ_LOG_DROPPED"
  ]),
  reused: Object.freeze([
    ...PH,
    ...SS,
    "UI_DUR_S",
    "UI_DUR_MIN",
    "UI_DUR_H",
    "UI_INTERNAL_ERROR",
    "SEC_SECRET_REDACTED",
    "SEC_RECORD_INVALID",
    "SEC_REFUSE_RUNTIME_INTEGRITY",
    "RF_UNKNOWN_FLAG",
    "START_TOOL_VERSION"
  ])
});
var ALL_VIZ_CODES = new Set(Object.values(VIZ_CODES).flat());
var PAGE_SUBSET_PREFIXES = Object.freeze(["UI_VIZ_", "PH_", "SS_", "UI_DUR_"]);
var FREEZE_REASON_CODES = /* @__PURE__ */ new Set(["EPOCH", "MASS", "PAUSED", "INCIDENT", "CONFIG", "NOHOOKS"]);
var HEALTH_REASON_CODES = /* @__PURE__ */ new Set(["HOST_THROTTLED", "BOARD_FULL"]);
var PUBLISH_PAUSE_CODES = /* @__PURE__ */ new Set(["OFFLINE", "AUTH", "NONRETRYABLE", "VERSION"]);
var STATUS_STATES = /* @__PURE__ */ new Set(["ok", "degraded", "offline", "frozen", "incident", "paused", "refused", "down"]);
var PH_CODES = new Set(PH);
var SS_CODES = new Set(SS);
var CHARACTER_BADGES = /* @__PURE__ */ new Set([
  "UI_VIZ_BADGE_VERSION",
  "UI_VIZ_BADGE_RULES",
  "UI_VIZ_BADGE_CREDIT",
  "UI_VIZ_BADGE_HEALTH"
]);
var REASON_CODES = /* @__PURE__ */ new Set([...FREEZE_REASON_CODES, ...HEALTH_REASON_CODES, ...PUBLISH_PAUSE_CODES]);
var PAGE_CODES = /* @__PURE__ */ new Set([
  ...[...ALL_VIZ_CODES].filter((c) => PAGE_SUBSET_PREFIXES.some((p) => c.startsWith(p))),
  ...REASON_CODES,
  "UI_INTERNAL_ERROR"
]);

// src/viz/cli/strings.ts
var EN_VIZ_CLI = {
  UI_VIZ_OPENED: { text: "Opened the read-only viewer in your browser. It stops 10 minutes after you close the tab." },
  UI_VIZ_URL: { text: "Open this link in your browser (it works once, within 2 minutes): {url}", params: { url: "url" } },
  UI_VIZ_OPEN_FAILED: { text: "Could not open a browser from here. To open the read-only viewer, run in a terminal: {cmd}", params: { cmd: "cmd" } },
  UI_VIZ_TERMINAL_ONLY: { text: "The read-only viewer opens only from a terminal. Run there: {cmd}", params: { cmd: "cmd" } },
  RF_VIZ_START_FAILED: {
    text: "cowork-sync: the viewer did not start (no ready report within 5 seconds, 15 on Windows, or its data folder failed the owner check) [RF_VIZ_START_FAILED]\nnext: /cowork doctor"
  },
  RF_VIZ_BIND_FAILED: { text: "cowork-sync: the viewer could not listen on 127.0.0.1 [RF_VIZ_BIND_FAILED]\nnext: /cowork doctor" },
  RF_VIZ_NO_ROOMS: {
    text: "cowork-sync: no room to show; pass --repo with the folder of a repository where cowork-sync runs, or --demo for demo data [RF_VIZ_NO_ROOMS]\nnext: /cowork start"
  },
  RF_VIZ_REPO_NOT_LIVE: {
    text: "cowork-sync: that folder is not a main worktree with a fetched cowork-sync board [RF_VIZ_REPO_NOT_LIVE]\nnext: /cowork start"
  },
  RF_VIZ_DEMO_INVALID: {
    text: "cowork-sync: the demo file is not a valid cowork-viz-demo/1 log (first bad line: {n}) [RF_VIZ_DEMO_INVALID]\nnext: (none: fix the demo file)",
    params: { n: "n" }
  },
  RF_UNKNOWN_FLAG: {
    text: "cowork-sync: unknown flag; view takes --no-open and either --demo, --demo=FILE or --repo FOLDER (repeatable) [RF_UNKNOWN_FLAG]\nnext: (none: run view with only those flags)"
  },
  START_TOOL_VERSION: {
    text: "cowork-sync: git 2.43 or newer is needed, installed outside your repositories [START_TOOL_VERSION]\nnext: /cowork doctor"
  },
  UI_INTERNAL_ERROR: {
    text: "cowork-sync: internal error; nothing was changed. To collect a report, run /cowork doctor --bundle with a folder outside this repository."
  }
};

// src/viz/i18n/en.ts
var COUNTED = { params: { n: "n" }, plural: "n" };
var EN_VIZ = {
  ...EN_VIZ_CLI,
  // Page states
  UI_VIZ_STOPPED: { text: "The viewer stopped. Run /cowork view to open it again." },
  UI_VIZ_LINK_EXPIRED: { text: "This link has expired. Run /cowork view again." },
  UI_VIZ_LINK_REUSED: {
    text: "This link was opened twice, so the viewer stopped. If you did not open it twice, another program or user on this PC may have opened it. Run /cowork view again."
  },
  UI_VIZ_NEED_LINK: { text: "Open the viewer with the link that /cowork view gives you." },
  UI_VIZ_BAD_HOST: { text: "This address is not the viewer. Open the link that /cowork view gives you." },
  UI_VIZ_NOT_FOUND: { text: "Nothing here." },
  UI_VIZ_NO_ROOMS: { text: "No rooms to show." },
  UI_VIZ_ROOM_AMBIGUOUS: { text: "This room matches more than one board on this PC, so it is not shown." },
  UI_VIZ_ROOM_DOWN: { text: "cowork-sync is not running on this PC" },
  UI_VIZ_ROOM_GONE: { text: "This room is no longer on this PC." },
  UI_VIZ_NO_BOARD: { text: "Part of the shared history is missing on this PC; waiting for the next fetch." },
  UI_VIZ_RECONNECTING: { text: "Reconnecting…" },
  UI_VIZ_VERSION_SKEW: { text: "cowork-sync on this PC is another version than the viewer." },
  UI_VIZ_NEWER_PROTOCOL: { text: "This board was written by a newer cowork-sync; parts of it are not shown. Update cowork-sync." },
  UI_VIZ_CHECKPOINT_MISMATCH: { text: "A board checkpoint does not match the history before it; the history as folded here is shown." },
  UI_VIZ_INCIDENT_FROZEN: { text: "The shared history was rewritten; this room stays at its last good scene." },
  UI_VIZ_STATUS_UNREADABLE: { text: "The status of cowork-sync on this PC could not be read." },
  UI_VIZ_LAST_FETCH: { text: "last fetch {n} min ago", params: { n: "n" } },
  UI_VIZ_BOARD_FULL: { text: "board full" },
  UI_VIZ_BOARD_NEAR_FULL: { text: "board nearly full" },
  UI_VIZ_DEMO_BANNER: { text: "Demo data — not your team" },
  UI_VIZ_DEMO_CAPTION_1: { text: "A team room opens: one branch, shared live through git." },
  UI_VIZ_DEMO_CAPTION_2: { text: "Three people join, each from their own PC." },
  UI_VIZ_DEMO_CAPTION_3: { text: "Each change-set lands on the desks of its files; paper planes fly to the other files it touched." },
  UI_VIZ_DEMO_CAPTION_4: { text: "A git command outside cowork-sync pauses one person; a busy host slows another down." },
  UI_VIZ_DEMO_CAPTION_5: { text: "Someone who has not shared for a while leans back. Three people, three PCs, only git in between." },
  UI_VIZ_CAUGHT_UP: { text: "caught up" },
  UI_VIZ_NEW_PILL: { text: "new" },
  UI_VIZ_MORE: { text: "+{n}", params: { n: "n" } },
  UI_VIZ_SEEN_AGO: { text: "seen {n} min ago", params: { n: "n" } },
  UI_VIZ_SEEN_BEFORE_OPEN: { text: "before this view opened" },
  // Scene labels
  UI_VIZ_YOU: { text: "you" },
  // {height}: a board height in plain digits, like every '#<height>' of the page (the log, the rewind bar): an 'id' (String(v)), never
  // an 'n', which Intl.NumberFormat would group as '#1,024' (final review section 4a, Group B)
  UI_VIZ_LAST_SHARED_HERE: { text: "last shared here: {path} (#{height})", params: { path: "path", height: "id" } },
  UI_VIZ_HOLDING: { text: "holding {label}", params: { label: "label" } },
  UI_VIZ_SHELF_DESK: { text: "more files in {zone}", params: { zone: "path" } },
  UI_VIZ_BIG_TABLE: { text: "{n} files", ...COUNTED, forms: { one: "{n} file", other: "{n} files" } },
  UI_VIZ_GRANT_PAUSE: { text: "paused for {name}'s change", params: { name: "name" } },
  UI_VIZ_HOST_REFUSED: { text: "the host refused pushes from this PC for a while; sharing has resumed" },
  UI_VIZ_LABEL_UNVERIFIED: { text: "label not verified" },
  UI_VIZ_SCENE_SUMMARY: {
    text: "{people} people, {sessions} Claude sessions, {open} requests open, {conflicts} conflicts",
    params: { people: "n", sessions: "n", open: "n", conflicts: "n" }
  },
  UI_VIZ_SIGN_BASE_MOVE: { text: "following the saved branch" },
  UI_VIZ_TAG_RESERVED: { text: "reserved for {id}", params: { id: "id" } },
  UI_VIZ_TAG_LINES: { text: "lines {lo}–{hi}", params: { lo: "n", hi: "n" } },
  UI_VIZ_TAG_CHECKS: { text: "waiting for checks" },
  UI_VIZ_CHIP_ASKED_AGAIN: { text: "asked again" },
  UI_VIZ_BUBBLE_GO_FIRST: { text: "go first? ~{est_minutes} min", params: { est_minutes: "n" } },
  UI_VIZ_BADGE_VERSION: { text: "another version" },
  UI_VIZ_BADGE_RULES: { text: "different rules" },
  UI_VIZ_BADGE_CREDIT: { text: "co-author credit" },
  UI_VIZ_BADGE_HEALTH: { text: "health notice" },
  // rev 2.5, F32 (12 section 3.8.1, verbatim): the "follow along" sense, never a word of surveillance (T-VIZ-follow-i18n)
  UI_VIZ_FOLLOWING: { text: "Following {name}", params: { name: "name" } },
  UI_VIZ_NOW_ASKS: { text: "asks {target} ({id})", params: { target: "name", id: "id" } },
  UI_VIZ_NOW_ASKED_BY: { text: "asked by {target} ({id})", params: { target: "name", id: "id" } },
  UI_VIZ_NOW_LAST_SHARED: { text: "last shared: {path} (#{height})", params: { path: "path", height: "id" } },
  UI_VIZ_NOW_LAST_SHARED_TABLE: { text: "last shared: a change too large to list (#{height})", params: { height: "id" } },
  UI_VIZ_NOW_NOTHING: { text: "Nothing held, asked or shared yet in this view." },
  UI_VIZ_NOW_NOT_HERE: { text: "{name} is not in this room at this point.", params: { name: "name" } },
  // FEAT-F32-11 (12 section 3.8.1): the follow end offered to the announcer
  UI_VIZ_FOLLOW_ENDED: { text: "Stopped following {name}", params: { name: "name" } },
  // Icons (screen-reader labels)
  UI_VIZ_ICON_QUEUED: { text: "queued until the turn ends" },
  UI_VIZ_ICON_ASKED: { text: "asked" },
  UI_VIZ_ICON_AWAITING_HUMAN: { text: "waiting for a person" },
  UI_VIZ_ICON_UNDELIVERABLE: { text: "could not be delivered" },
  UI_VIZ_ICON_ACCEPTED: { text: "accepted" },
  UI_VIZ_ICON_DECLINED: { text: "declined" },
  UI_VIZ_ICON_LATER: { text: "later" },
  UI_VIZ_ICON_DAEMON: { text: "answered by cowork-sync" },
  UI_VIZ_ICON_WAKE: { text: "woken up to work" },
  // Cards
  UI_VIZ_CARD_ROOM_OPEN: { text: "The room opened" },
  UI_VIZ_CARD_JOIN: { text: "{name} joined", params: { name: "name" } },
  UI_VIZ_CARD_REJOIN: { text: "{name} joined again", params: { name: "name" } },
  UI_VIZ_CARD_LEAVE: { text: "{name} left", params: { name: "name" } },
  UI_VIZ_CARD_SEAT_START: { text: "{name} started a Claude session", params: { name: "name" } },
  UI_VIZ_CARD_SEAT_END: { text: "{name} ended a Claude session", params: { name: "name" } },
  UI_VIZ_CARD_REQUEST: { text: "{name} asked {target} about {path} ({id})", params: { name: "name", target: "name", path: "path", id: "id" } },
  UI_VIZ_CARD_ANSWER: { text: "{name} answered {id}", params: { name: "name", id: "id" } },
  UI_VIZ_CARD_NOTE: { text: "{name} left a note", params: { name: "name" } },
  UI_VIZ_CARD_K4: { text: "{name}'s change to {path} could not be applied and is kept aside ({id})", params: { name: "name", path: "path", id: "id" } },
  UI_VIZ_CARD_CONFLICT: { text: "{name}'s change to {path} is held ({id})", params: { name: "name", path: "path", id: "id" } },
  UI_VIZ_CARD_BREACH: {
    text: "{name}'s change touches lines {target} holds in {path} ({id})",
    params: { name: "name", target: "name", path: "path", id: "id" }
  },
  UI_VIZ_CARD_ABSENT: { text: "{name} is not answering; their claims no longer block", params: { name: "name" } },
  UI_VIZ_CARD_SAVE: { text: "{name} saved", params: { name: "name" } },
  UI_VIZ_CARD_FREEZE: { text: "{name} paused sharing", params: { name: "name" } },
  UI_VIZ_CARD_THAW: { text: "{name} resumed sharing", params: { name: "name" } },
  UI_VIZ_CARD_SLOWED: { text: "{name} is sharing more slowly (the host is limiting pushes)", params: { name: "name" } },
  UI_VIZ_CARD_NONRETRYABLE: { text: "The host refused pushes from {name}'s PC for a while; sharing has resumed", params: { name: "name" } },
  UI_VIZ_CARD_BASE_MOVE: { text: "The room now follows the saved branch" },
  UI_VIZ_CARD_BOARD_FULL: { text: "The shared board is full" },
  UI_VIZ_CARD_VERSION: { text: "{name} now runs another cowork-sync version", params: { name: "name" } },
  UI_VIZ_CARD_RULES: { text: "{name} uses different rules from the team", params: { name: "name" } },
  UI_VIZ_CARD_HEALTH: { text: "{name} reported a health notice", params: { name: "name" } },
  UI_VIZ_CARD_PUBLISH: {
    text: "{name} shared {n} files",
    params: { name: "name", n: "n" },
    plural: "n",
    forms: { one: "{name} shared {n} file", other: "{name} shared {n} files" }
  },
  // Recording (8b)
  UI_VIZ_RECORD_NOTICE: { text: "This recording will show your teammates' names, file names and notes." },
  UI_VIZ_RECORD_UNSUPPORTED: { text: "This browser cannot record the view." },
  UI_VIZ_RECORD_CAP: { text: "The recording stopped at its length limit." },
  UI_VIZ_RECORD_SIZE: { text: "The recording stopped at its size limit." },
  UI_VIZ_RECORD_INTERRUPTED: { text: "The recording was interrupted." },
  UI_VIZ_ANON_ROOM: { text: "room" },
  UI_VIZ_ANON_NAME_APRICOT: { text: "Apricot" },
  UI_VIZ_ANON_NAME_AMBER: { text: "Amber" },
  UI_VIZ_ANON_NAME_SKY: { text: "Sky" },
  UI_VIZ_ANON_NAME_GREEN: { text: "Green" },
  UI_VIZ_ANON_NAME_LEMON: { text: "Lemon" },
  UI_VIZ_ANON_NAME_BLUE: { text: "Blue" },
  UI_VIZ_ANON_NAME_PINK: { text: "Pink" },
  UI_VIZ_ACC_BEANIE: { text: "beanie" },
  UI_VIZ_ACC_HEADPHONES: { text: "headphones" },
  UI_VIZ_ACC_SUNGLASSES: { text: "sunglasses" },
  UI_VIZ_ACC_SCARF: { text: "scarf" },
  UI_VIZ_ACC_SPROUT: { text: "sprout" },
  UI_VIZ_ACC_CAP: { text: "cap" },
  UI_VIZ_ACC_BOW: { text: "bow" },
  UI_VIZ_ACC_GLASSES: { text: "glasses" },
  // Controls and filters
  UI_VIZ_CTRL_PLAY: { text: "Play" },
  UI_VIZ_CTRL_PAUSE: { text: "Pause" },
  UI_VIZ_CTRL_LIVE: { text: "Live" },
  UI_VIZ_CTRL_SPEED: { text: "Speed" },
  UI_VIZ_CTRL_LOAD_EARLIER: { text: "Load earlier" },
  UI_VIZ_CTRL_RECORD: { text: "Record" },
  UI_VIZ_CTRL_REDUCED_MOTION: { text: "Reduce motion" },
  UI_VIZ_CTRL_LANGUAGE: { text: "Language" },
  UI_VIZ_CTRL_ZOOM: { text: "Zoom" },
  UI_VIZ_CTRL_COARSE: { text: "One table per folder" },
  UI_VIZ_CTRL_ANONYMIZE: { text: "Anonymize" },
  UI_VIZ_FILTER_ALL: { text: "All" },
  UI_VIZ_FILTER_PERSON: { text: "Person" },
  UI_VIZ_FILTER_FILE: { text: "File" },
  UI_VIZ_FILTER_CONVERSATION: { text: "Conversations" },
  UI_VIZ_FILTER_ACTIVITY: { text: "Activity" },
  UI_VIZ_FILTER_CONFLICTS: { text: "Conflicts" },
  UI_VIZ_FILTER_SYSTEM: { text: "System" },
  UI_VIZ_CTRL_FOLLOW: { text: "Follow" },
  UI_VIZ_CTRL_POSITION: { text: "Replay position" },
  // Log only
  SEC_VIZ_BAD_HOST: { text: "A request with a foreign Host header was refused." },
  SEC_VIZ_BAD_ORIGIN: { text: "A request from another origin was refused." },
  SEC_VIZ_BAD_TOKEN: { text: "A request without a valid session was refused." },
  SEC_VIZ_LAUNCH_REUSED: { text: "The launch link was presented a second time." },
  SEC_VIZ_LAUNCH_EXPIRED: { text: "An expired launch link was presented." },
  SEC_VIZ_METHOD: { text: "A request with a method the viewer does not serve was refused." },
  SEC_VIZ_LIMIT: { text: "A request over a size or time limit was refused." },
  VIZ_EXIT_IDLE: { text: "The viewer stopped: no page was open for 10 minutes." },
  VIZ_EXIT_LIFETIME: { text: "The viewer stopped after 24 hours." },
  VIZ_EXIT_LAUNCH_UNUSED: { text: "The viewer stopped: its link was not opened within 2 minutes." },
  VIZ_EXIT_LAUNCH_REUSED: { text: "The viewer stopped: its link was opened twice." },
  VIZ_EXIT_PLUGIN_REMOVED: { text: "The viewer stopped: cowork-sync was removed or updated." },
  VIZ_EXIT_SIGNAL: { text: "The viewer stopped on a signal." },
  VIZ_LOG_DROPPED: {
    text: "The viewer log dropped {n} lines while it could not rotate.",
    ...COUNTED,
    forms: { one: "The viewer log dropped {n} line while it could not rotate.", other: "The viewer log dropped {n} lines while it could not rotate." }
  },
  // Reused: peer health and seat states (10-product section 3.14, verbatim), durations, shared codes
  PH_OK: { text: "live" },
  PH_OFFLINE: { text: "offline" },
  PH_PAUSED: { text: "paused" },
  PH_FROZEN: { text: "paused ({reason})", params: { reason: "reason" } },
  PH_NOT_COORDINATED: { text: "not coordinated (hooks off)" },
  PH_PRESUMED_ABSENT: { text: "not answering (claims no longer block)" },
  PH_LEFT: { text: "left" },
  PH_SLOWED: { text: "live, sharing slower (host limiting pushes)" },
  SS_FULL: { text: "coordinated" },
  SS_HOOK_ONLY: { text: "coordinated; notices shown at its next action" },
  SS_NO_MCP: { text: "coordinated; Claude cannot answer requests (MCP off)" },
  SS_NO_HOOKS: { text: "not coordinated (hooks off)" },
  SS_DEGRADED: { text: "coordination unreliable right now" },
  SS_PAUSED: { text: "paused" },
  SS_PULL_MODE: { text: "over its notice budget; notices shown at its next prompt" },
  UI_DUR_S: { text: "{n} seconds", ...COUNTED, forms: { one: "{n} second", other: "{n} seconds" } },
  UI_DUR_MIN: { text: "{n} minutes", ...COUNTED, forms: { one: "{n} minute", other: "{n} minutes" } },
  UI_DUR_H: { text: "{n} hours", ...COUNTED, forms: { one: "{n} hour", other: "{n} hours" } },
  SEC_SECRET_REDACTED: { text: "A value that looked like a secret was hidden." },
  SEC_RECORD_INVALID: { text: "A board record failed validation and was ignored." },
  SEC_REFUSE_RUNTIME_INTEGRITY: {
    text: "cowork-sync: the installed viewer does not match its checksum [SEC_REFUSE_RUNTIME_INTEGRITY]\nnext: /cowork doctor"
  },
  // Reason codes a {reason} parameter nests (R-V43): FREEZE_REASON_CODES, HEALTH_REASON_CODES, PUBLISH_PAUSE_CODES
  EPOCH: { text: "a git command outside cowork-sync" },
  MASS: { text: "a very large change" },
  PAUSED: { text: "paused by hand" },
  INCIDENT: { text: "the shared history was rewritten" },
  CONFIG: { text: "a setting changed" },
  NOHOOKS: { text: "hooks are off" },
  HOST_THROTTLED: { text: "the host is limiting pushes" },
  BOARD_FULL: { text: "the shared board is full" },
  OFFLINE: { text: "offline" },
  AUTH: { text: "signing in to the host failed" },
  NONRETRYABLE: { text: "the host refused a push" },
  VERSION: { text: "another cowork-sync version" }
};

// src/viz/server/project.ts
import { createHash as createHash3 } from "node:crypto";

// src/sec/validators.ts
var MAX_PATH_BYTES = 4096;
var LONE_SURROGATE2 = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;
function validPathSyntax(p) {
  if (typeof p !== "string" || p.length === 0) return false;
  if (p.includes("\0") || p.includes("\\") || p.includes(":") || p.startsWith("/")) return false;
  if (LONE_SURROGATE2.test(p)) return false;
  if (Buffer.byteLength(p, "utf8") > MAX_PATH_BYTES) return false;
  if (p.normalize("NFC") !== p) return false;
  for (const component of p.split("/")) {
    if (component.length === 0 || component === "." || component === "..") return false;
  }
  return true;
}
var HEX128 = /^[0-9a-f]{32}$/;
var CLAIM_ID = /^[a-z2-7]{16}$/;
var SEQ = /^[1-9][0-9]*$/;
var ULID = /^[0-7][0-9A-HJKMNP-TV-Z]{25}$/;
function validOpId(s) {
  const parts = s.split("/");
  return parts.length === 3 && HEX128.test(parts[0] ?? "") && HEX128.test(parts[1] ?? "") && SEQ.test(parts[2] ?? "");
}
function validCsId(s) {
  const parts = s.split("/");
  if (parts.length === 2) return HEX128.test(parts[0] ?? "") && SEQ.test(parts[1] ?? "");
  if (parts.length === 3) return HEX128.test(parts[0] ?? "") && parts[1] === "human" && SEQ.test(parts[2] ?? "");
  return false;
}
function validId(kind, s) {
  if (typeof s !== "string") return false;
  switch (kind) {
    case "op":
      return validOpId(s);
    case "ulid":
      return ULID.test(s);
    case "cs":
      return validCsId(s);
    case "hex128":
      return HEX128.test(s);
    case "claim":
      return CLAIM_ID.test(s);
  }
}
var NAME = /^[\p{L}\p{M}\p{N}_ .'-]{1,64}$/u;
function validName(s) {
  return typeof s === "string" && NAME.test(s);
}

// src/board/ids.ts
function parseOpId(s) {
  if (!validId("op", s)) return null;
  const [peer, epoch, seqText] = s.split("/");
  const seq = Number(seqText);
  if (!Number.isSafeInteger(seq) || String(seq) !== seqText) return null;
  return { peer, epoch, seq };
}
var CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
function base32c(bytes2) {
  let out = "";
  let acc = 0;
  let bits = 0;
  for (const byte of bytes2) {
    acc = acc << 8 | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += CROCKFORD[acc >>> bits & 31];
    }
    acc &= (1 << bits) - 1;
  }
  if (bits > 0) out += CROCKFORD[acc << 5 - bits & 31];
  return out;
}

// src/data/zone.ts
var ROOT_ZONE = "·";
function zone(p) {
  const parts = p.split("/");
  if (parts.length >= 3) return `${parts[0]}/${parts[1]}`;
  if (parts.length === 2) return parts[0];
  return ROOT_ZONE;
}

// src/viz/model/layout.ts
var ZONES_MAX = 15;
var CELLS_PER_ZONE = 4;
var SLOTS_PER_CELL = 6;
var FILE_DESKS_PER_ZONE = 23;
var OVERFLOW_ZONE = "…";
var BIG_TABLE_KEY = "⌂";
var BIG_TABLE = 0;
var DOOR = Object.freeze({ x: 1, y: 0 });
function makeDesk(d) {
  return Object.freeze({
    ordinal: d.ordinal,
    key: d.key,
    kind: d.kind,
    zone: d.zone,
    cell: d.cell,
    slot: d.slot,
    path: d.path,
    lockbox: d.lockbox ?? false,
    first: d.first
  });
}
function copyZone(z) {
  return { index: z.index, key: z.key, cells: [...z.cells] };
}
var BIG_TABLE_DESK = makeDesk({ ordinal: BIG_TABLE, key: BIG_TABLE_KEY, kind: "big_table", zone: null, cell: null, slot: null, path: null, first: 0 });
function emptyLayout() {
  return { version: 0, zones: [], desks: [BIG_TABLE_DESK], homeOrder: [], deskOf: /* @__PURE__ */ new Map() };
}
var KEY_ESCAPE = ":";
var RESERVED_SEGMENTS = /* @__PURE__ */ new Set([OVERFLOW_ZONE, ROOT_ZONE, BIG_TABLE_KEY]);
function pathKey(s) {
  return s.split("/").map((seg) => RESERVED_SEGMENTS.has(seg) || seg.startsWith(KEY_ESCAPE) ? KEY_ESCAPE + seg : seg).join("/");
}
function unPathKey(s) {
  return s.split("/").map((seg) => seg.startsWith(KEY_ESCAPE) ? seg.slice(KEY_ESCAPE.length) : seg).join("/");
}
function zoneKeyOf(p) {
  return p.includes("/") ? pathKey(zone(p)) : ROOT_ZONE;
}
var LayoutFrozenError = class extends Error {
  constructor(message) {
    super(message);
    this.name = "LayoutFrozenError";
  }
};
var LayoutBuilder = class {
  version;
  zones;
  zoneByKey = /* @__PURE__ */ new Map();
  desks;
  deskOf;
  /** Overflow folder zone(p) → its folder desk in '…'. */
  folderOf = /* @__PURE__ */ new Map();
  homeOrder;
  homeSet;
  cells;
  regularZones;
  frozen = false;
  takenVersion;
  takenDesks;
  takenHome;
  grown = /* @__PURE__ */ new Set();
  constructor(base) {
    this.version = base.version;
    this.zones = base.zones.map(copyZone);
    this.desks = base.desks.map((d) => makeDesk(d));
    this.deskOf = new Map(base.deskOf);
    this.homeOrder = [...base.homeOrder];
    this.homeSet = new Set(this.homeOrder);
    this.cells = 0;
    this.regularZones = 0;
    const states = this.zones.map((zone2) => ({ zone: zone2, deskCount: 0, shelf: null }));
    for (const zs of states) {
      this.zoneByKey.set(zs.zone.key, zs);
      this.cells += zs.zone.cells.length;
      if (zs.zone.key !== OVERFLOW_ZONE) this.regularZones++;
    }
    for (const d of this.desks) {
      if (d.zone === null) continue;
      const zs = states[d.zone];
      if (zs === void 0) throw new RangeError(`layout: desk ${d.ordinal} names zone ${d.zone}, which does not exist`);
      if (d.kind === "shelf") zs.shelf = d.ordinal;
      else zs.deskCount++;
      if (d.kind === "folder") this.folderOf.set(d.key.slice(0, -1), d.ordinal);
    }
    this.takenVersion = this.version;
    this.takenDesks = this.desks.length;
    this.takenHome = this.homeOrder.length;
  }
  /** The desk of a desk-eligible path, allocated on first touch at height h (Desk.first = h). */
  desk(path2, h) {
    const known = this.deskOf.get(path2);
    if (known !== void 0) return known;
    if (this.frozen) throw new LayoutFrozenError(`layout is frozen: no desk for a path first touched at height ${h}`);
    let key = zoneKeyOf(path2);
    let folder = null;
    let zs = this.zoneByKey.get(key);
    if (zs === void 0 && this.regularZones >= ZONES_MAX) {
      folder = key;
      const existing = this.folderOf.get(folder);
      if (existing !== void 0) {
        this.deskOf.set(path2, existing);
        return existing;
      }
      key = OVERFLOW_ZONE;
      zs = this.zoneByKey.get(key);
    }
    zs ??= this.newZone(key);
    let ref;
    if (zs.deskCount < FILE_DESKS_PER_ZONE) {
      const n = zs.deskCount;
      const cellIndex = Math.floor(n / SLOTS_PER_CELL);
      if (cellIndex >= zs.zone.cells.length) this.addCell(zs);
      ref = this.addDesk({
        kind: folder === null ? "file" : "folder",
        key: folder === null ? pathKey(path2) : `${folder}/`,
        zone: zs.zone.index,
        cell: zs.zone.cells[cellIndex],
        slot: n % SLOTS_PER_CELL,
        path: folder === null ? path2 : null,
        first: h
      });
      zs.deskCount++;
      if (folder !== null) this.folderOf.set(folder, ref);
    } else {
      if (zs.shelf === null) {
        zs.shelf = this.addDesk({
          kind: "shelf",
          key: `${zs.zone.key}/${OVERFLOW_ZONE}`,
          zone: zs.zone.index,
          cell: zs.zone.cells[CELLS_PER_ZONE - 1],
          slot: SLOTS_PER_CELL - 1,
          path: null,
          first: h
        });
      }
      ref = zs.shelf;
    }
    this.deskOf.set(path2, ref);
    return ref;
  }
  has(path2) {
    return this.deskOf.has(path2);
  }
  /** Appends a peer to homeOrder when absent, one version step (R-V57); home spots never move (§3.6). */
  home(peer) {
    if (this.homeSet.has(peer)) return;
    if (this.frozen) throw new LayoutFrozenError("layout is frozen: no new home spot");
    this.homeSet.add(peer);
    this.homeOrder.push(peer);
    this.version++;
  }
  /** Later allocation throws LayoutFrozenError (re-fold of a retained range on the head layout). */
  freeze() {
    this.frozen = true;
  }
  /** A snapshot: new arrays, new zones and a new Map; desks are immutable and shared. */
  layout() {
    return { version: this.version, zones: this.zones.map(copyZone), desks: [...this.desks], homeOrder: [...this.homeOrder], deskOf: new Map(this.deskOf) };
  }
  /** The additions since the previous takeDelta (or the base): new or grown zones, new desks, new home entries; null when none. */
  takeDelta() {
    if (this.desks.length === this.takenDesks && this.homeOrder.length === this.takenHome && this.grown.size === 0) return null;
    const d = {
      fromVersion: this.takenVersion,
      version: this.version,
      zones: [...this.grown].sort((a, b) => a - b).map((i) => copyZone(this.zones[i])),
      desks: this.desks.slice(this.takenDesks),
      homeOrder: this.homeOrder.slice(this.takenHome)
    };
    this.takenVersion = this.version;
    this.takenDesks = this.desks.length;
    this.takenHome = this.homeOrder.length;
    this.grown.clear();
    return d;
  }
  newZone(key) {
    const zone2 = { index: this.zones.length, key, cells: [] };
    const zs = { zone: zone2, deskCount: 0, shelf: null };
    this.zones.push(zone2);
    this.zoneByKey.set(key, zs);
    if (key !== OVERFLOW_ZONE) this.regularZones++;
    this.addCell(zs);
    return zs;
  }
  /** The next free grid cell, in creation order. */
  addCell(zs) {
    if (zs.zone.cells.length >= CELLS_PER_ZONE) throw new RangeError(`layout: zone ${zs.zone.index} already has ${CELLS_PER_ZONE} cells`);
    zs.zone.cells.push(this.cells++);
    this.grown.add(zs.zone.index);
    this.version++;
  }
  addDesk(d) {
    const desk = makeDesk({ ordinal: this.desks.length, ...d });
    this.desks.push(desk);
    this.version++;
    return desk.ordinal;
  }
};
function plaqueOf(d) {
  if (d.kind === "file") {
    const p = d.path ?? unPathKey(d.key);
    return p.slice(p.lastIndexOf("/") + 1);
  }
  if (d.kind === "folder") return unPathKey(d.key.endsWith("/") ? d.key.slice(0, -1) : d.key);
  return null;
}

// src/viz/model/events.ts
var KINDS = [
  "room_open",
  "person_enter",
  "person_respawn",
  "pet_poof",
  "claim_release",
  "person_badge",
  "person_exit",
  "pet_spawn",
  "publish",
  "room_sign",
  "person_freeze",
  "person_thaw",
  "person_slowed",
  "room_badge",
  "person_bang",
  "conflict",
  "box",
  "claim_take",
  "claim_move",
  "claim_stale",
  "claim_reserve",
  "grant_start",
  "grant_end",
  "request_open",
  "request_status",
  "answer",
  "note",
  "person_absent",
  "save",
  "person_ghost",
  "person_unghost",
  "pose_relaxed"
];
var SCENE_EVENT_KINDS = Object.freeze([...KINDS]);
var SUB_ROOM = 0;
var SUB_CODE = 1001;
var SUB_DERIVED = 1002;
function actorKey(a) {
  return "peer" in a ? `p:${a.peer}` : `s:${a.seat}`;
}

// src/viz/model/placement.ts
function comparePos(a, b) {
  if (a.height !== b.height) return a.height < b.height ? -1 : 1;
  if (a.sub !== b.sub) return a.sub < b.sub ? -1 : 1;
  if (a.k !== b.k) return a.k < b.k ? -1 : 1;
  return 0;
}
function targetDesk(desks, layout, lastDesk) {
  if (desks.length === 0) return { target: BIG_TABLE, others: [] };
  const count = /* @__PURE__ */ new Map();
  for (const d of desks) count.set(d, (count.get(d) ?? 0) + 1);
  let max = 0;
  for (const n of count.values()) if (n > max) max = n;
  const tied = [...count.keys()].filter((d) => count.get(d) === max);
  const target = lastDesk !== null && tied.includes(lastDesk) ? lastDesk : tied.reduce((a, b) => compareDeskKeys(layout, a, b) <= 0 ? a : b);
  return { target, others: [...count.keys()].filter((d) => d !== target).sort((a, b) => a - b) };
}
function compareDeskKeys(layout, a, b) {
  const ka = layout.desks[a]?.key, kb = layout.desks[b]?.key;
  if (ka !== void 0 && kb !== void 0 && ka !== kb) return ka < kb ? -1 : 1;
  if (ka === void 0 && kb !== void 0) return 1;
  if (kb === void 0 && ka !== void 0) return -1;
  return a - b;
}
function homeSpot(layout, peer) {
  const i = layout.homeOrder.indexOf(peer);
  return i >= 0 ? i : layout.homeOrder.length;
}
function indexOf(s) {
  const ix = { requestsFrom: /* @__PURE__ */ new Map(), newestHeld: /* @__PURE__ */ new Map(), stoolDesks: /* @__PURE__ */ new Map(), petsOf: /* @__PURE__ */ new Map() };
  for (const [id, r] of s.requests) push(ix.requestsFrom, actorKey(r.from), { id, holder: r.holder, desk: r.desk });
  for (const c of s.claims.values()) {
    if (!c.stale) {
      const cur = ix.newestHeld.get(c.seat);
      if (cur === void 0 || comparePos(c.at, cur.at) > 0) ix.newestHeld.set(c.seat, { desk: c.desk, at: c.at });
    }
    if (c.grantee !== null) add(ix.stoolDesks, actorKey(c.grantee), c.desk);
  }
  for (const [seat, p] of s.pets) if (p.live) push(ix.petsOf, p.owner, [seat, p]);
  return ix;
}
function push(m, k, v) {
  const a = m.get(k);
  if (a === void 0) m.set(k, [v]);
  else a.push(v);
}
function add(m, k, v) {
  const a = m.get(k);
  if (a === void 0) m.set(k, /* @__PURE__ */ new Set([v]));
  else a.add(v);
}
var copyActor = (a) => "peer" in a ? { peer: a.peer } : { seat: a.seat };
var sameActor = (a, b) => actorKey(a) === actorKey(b);
function deskOfPlace(p) {
  return p.at === "home" || p.at === "behind" ? null : p.desk;
}
function pickDesk(s, candidates, hinted, current) {
  if (hinted !== null && candidates.has(hinted)) return hinted;
  if (current !== null && candidates.has(current)) return current;
  let best = null, bestEvent = -Infinity;
  for (const d of candidates) {
    const e = s.desks.get(d)?.lastEvent ?? -1;
    if (best === null || e > bestEvent || e === bestEvent && d < best) {
      best = d;
      bestEvent = e;
    }
  }
  return best;
}
function facingOf(ix, key, current, hint) {
  const requests = ix.requestsFrom.get(key);
  if (requests === void 0) return null;
  if (hint !== null && hint.actor === key && hint.kind === "face") {
    const r = requests.find((q) => q.id === hint.request);
    if (r !== void 0) return { at: "facing", actor: copyActor(r.holder), desk: r.desk };
  }
  if (current.at === "facing") {
    const cur = current;
    const r = requests.find((q) => q.desk === cur.desk && sameActor(q.holder, cur.actor));
    if (r !== void 0) return { at: "facing", actor: copyActor(r.holder), desk: r.desk };
  }
  return null;
}
function petSpot(s, ix, seat, p, hint) {
  if (!p.live) return { place: { at: "behind", peer: p.owner } };
  const key = actorKey({ seat });
  const facing = facingOf(ix, key, p.place, hint);
  if (facing !== null) return { place: facing };
  const held = ix.newestHeld.get(seat);
  if (held !== void 0) return { desk: held.desk };
  const stools = ix.stoolDesks.get(key);
  if (stools !== void 0) {
    const at = pickDesk(s, stools, hint !== null && hint.actor === key && hint.kind === "stool" ? hint.desk : null, p.place.at === "stool" ? p.place.desk : null);
    return { place: { at: "stool", desk: at } };
  }
  if (p.lastDesk !== null) return { desk: p.lastDesk };
  return { place: { at: "behind", peer: p.owner } };
}
function characterSpot(s, ix, layout, peer, c, petSpots, hint) {
  const home = { place: { at: "home", spot: homeSpot(layout, peer) } };
  if (c.absent || c.ghost) return home;
  const facing = facingOf(ix, actorKey({ peer }), c.place, hint);
  if (facing !== null) return { place: facing };
  const pets = ix.petsOf.get(peer) ?? [];
  if (c.lastPublish !== null && c.lastDesk !== null) {
    const lastPublish = c.lastPublish;
    if (pets.every(([, p]) => p.lastClaimOp === null || comparePos(lastPublish, p.lastClaimOp) > 0)) return { desk: c.lastDesk };
  }
  if (pets.some(([seat]) => ix.newestHeld.has(seat))) {
    const count = /* @__PURE__ */ new Map();
    for (const [seat] of pets) {
      const sp = petSpots.get(actorKey({ seat }));
      const d = sp === void 0 ? null : "desk" in sp ? sp.desk : sp.place.at === "stool" ? sp.place.desk : null;
      if (d !== null) count.set(d, (count.get(d) ?? 0) + 1);
    }
    let max = 0;
    for (const n of count.values()) if (n > max) max = n;
    if (max > 0) {
      const tied = new Set([...count.keys()].filter((d) => count.get(d) === max));
      return { place: { at: "beside", desk: pickDesk(s, tied, null, c.place.at === "beside" ? c.place.desk : null) } };
    }
  }
  return home;
}
function heldAt(s, d) {
  const out = /* @__PURE__ */ new Map();
  for (const c of s.claims.values()) {
    if (c.stale || c.desk !== d) continue;
    const cur = out.get(c.seat);
    if (cur === void 0 || comparePos(c.at, cur) > 0) out.set(c.seat, c.at);
  }
  return out;
}
function seatOrder(s, d, actors) {
  const held = heldAt(s, d);
  const stateOf = (a) => "peer" in a ? s.characters.get(a.peer) : s.pets.get(a.seat);
  const newestFirst = (x, y) => x === null ? y === null ? 0 : 1 : y === null ? -1 : comparePos(y, x);
  const fallback = (a, b) => {
    const va = "seat" in a ? s.pets.get(a.seat)?.variant ?? 0 : -1, vb = "seat" in b ? s.pets.get(b.seat)?.variant ?? 0 : -1;
    if (va !== vb) return va - vb;
    const ka = actorKey(a), kb = actorKey(b);
    return ka < kb ? -1 : ka > kb ? 1 : 0;
  };
  const heldOf = (a) => "seat" in a ? held.get(a.seat) ?? null : null;
  const holders = actors.filter((a) => heldOf(a) !== null);
  const publishers = actors.filter((a) => heldOf(a) === null);
  holders.sort((a, b) => newestFirst(heldOf(a), heldOf(b)) || fallback(a, b));
  publishers.sort((a, b) => newestFirst(stateOf(a)?.lastPublish ?? null, stateOf(b)?.lastPublish ?? null) || fallback(a, b));
  return [...holders, ...publishers];
}
var VISITOR_TILES_SHOWN = 4;
function seatsOf(order) {
  const rest = order.slice(1);
  return { chair: order[0] === void 0 ? null : copyActor(order[0]), visitors: rest.slice(0, VISITOR_TILES_SHOWN).map(copyActor), more: Math.max(0, rest.length - VISITOR_TILES_SHOWN) };
}
function seatPlace(d, i) {
  return i === 0 ? { at: "chair", desk: d } : { at: "visitor", desk: d, tile: i - 1 };
}
var sitPose = (p) => p.at === "chair" || p.at === "stool" ? "sit" : "idle";
function samePlace(a, b) {
  switch (a.at) {
    case "home":
      return b.at === "home" && a.spot === b.spot;
    case "behind":
      return b.at === "behind" && a.peer === b.peer;
    case "visitor":
      return b.at === "visitor" && a.desk === b.desk && a.tile === b.tile;
    case "facing":
      return b.at === "facing" && a.desk === b.desk && sameActor(a.actor, b.actor);
    default:
      return b.at === a.at && deskOfPlace(b) === a.desk;
  }
}
var emptyDesk = () => ({ lastEvent: null, chair: null, visitors: [], more: 0, claims: [] });
function settlePlaces(s, layout, hint, reset) {
  const ix = indexOf(s);
  const spots = /* @__PURE__ */ new Map();
  for (const [seat, p] of s.pets) if (p.live) spots.set(actorKey({ seat }), petSpot(s, ix, seat, p, hint));
  for (const [peer, c] of s.characters) spots.set(actorKey({ peer }), characterSpot(s, ix, layout, peer, c, spots, hint));
  const groups = /* @__PURE__ */ new Map();
  const actorOf = (key, peerOrSeat, isPeer) => {
    const sp = spots.get(key);
    if ("desk" in sp) push(groups, sp.desk, isPeer ? { peer: peerOrSeat } : { seat: peerOrSeat });
  };
  for (const peer of s.characters.keys()) actorOf(actorKey({ peer }), peer, true);
  for (const [seat, p] of s.pets) if (p.live) actorOf(actorKey({ seat }), seat, false);
  const places = /* @__PURE__ */ new Map();
  for (const [key, sp] of spots) if ("place" in sp) places.set(key, sp.place);
  for (const [d, actors] of groups) {
    const order = seatOrder(s, d, actors);
    order.forEach((a, i) => places.set(actorKey(a), seatPlace(d, i)));
    const ds = s.desks.get(d) ?? emptyDesk();
    Object.assign(ds, seatsOf(order));
    s.desks.set(d, ds);
  }
  for (const [d, ds] of s.desks) {
    if (!groups.has(d)) Object.assign(ds, { chair: null, visitors: [], more: 0 });
    if (ds.lastEvent === null && ds.chair === null && ds.visitors.length === 0 && ds.claims.length === 0) s.desks.delete(d);
  }
  const apply = (key, st) => {
    const np = places.get(key);
    const moved = !samePlace(st.place, np);
    st.place = np;
    if (moved || key === reset) st.pose = sitPose(np);
  };
  for (const [peer, c] of s.characters) apply(actorKey({ peer }), c);
  for (const [seat, p] of s.pets) if (p.live) apply(actorKey({ seat }), p);
}

// src/viz/model/scene.ts
var RELAX_HEIGHTS = 64;
function emptyScene(at) {
  return {
    at: { height: at.height, sub: at.sub, k: at.k },
    badge: "none",
    branchMovedAt: null,
    characters: /* @__PURE__ */ new Map(),
    pets: /* @__PURE__ */ new Map(),
    desks: /* @__PURE__ */ new Map(),
    claims: /* @__PURE__ */ new Map(),
    requests: /* @__PURE__ */ new Map(),
    boxes: /* @__PURE__ */ new Map(),
    bangs: /* @__PURE__ */ new Map(),
    beat: []
  };
}
function copyData(v) {
  if (typeof v !== "object" || v === null) return v;
  if (Array.isArray(v)) {
    const out2 = new Array(v.length);
    for (let i = 0; i < v.length; i++) out2[i] = copyData(v[i]);
    return out2;
  }
  if (v instanceof Map) {
    const out2 = /* @__PURE__ */ new Map();
    for (const [k, x] of v) out2.set(k, copyData(x));
    return out2;
  }
  if (v instanceof Set) {
    const out2 = /* @__PURE__ */ new Set();
    for (const x of v) out2.add(copyData(x));
    return out2;
  }
  const out = {};
  for (const k of Object.keys(v)) out[k] = copyData(v[k]);
  return out;
}
function cloneScene(s) {
  return copyData(s);
}
var posOf = (p) => ({ height: p.height, sub: p.sub, k: p.k });
var copyActor2 = (a) => "peer" in a ? { peer: a.peer } : { seat: a.seat };
function deskEntry(s, d) {
  let ds = s.desks.get(d);
  if (ds === void 0) {
    ds = { lastEvent: null, chair: null, visitors: [], more: 0, claims: [] };
    s.desks.set(d, ds);
  }
  return ds;
}
function touch(s, d, h) {
  if (d !== null) deskEntry(s, d).lastEvent = h;
}
function dropClaim(s, id, d) {
  const ds = s.desks.get(d);
  if (ds !== void 0) ds.claims = ds.claims.filter((x) => x !== id);
}
function listClaim(s, id, c) {
  const ds = deskEntry(s, c.desk);
  const before = (x) => {
    const o = s.claims.get(x);
    return o !== void 0 && (o.order < c.order || o.order === c.order && comparePos(o.at, c.at) < 0);
  };
  let i = 0;
  while (i < ds.claims.length && before(ds.claims[i])) i++;
  ds.claims.splice(i, 0, id);
}
function actorState(s, a) {
  if ("peer" in a) return s.characters.get(a.peer);
  const p = s.pets.get(a.seat);
  return p !== void 0 && p.live ? p : void 0;
}
function character(s, peer, f) {
  const c = s.characters.get(peer);
  if (c !== void 0) f(c);
}
function step(s, e, layout) {
  if (e.height !== s.at.height) s.beat = [];
  s.beat.push(copyData(e));
  s.at = posOf(e);
  let hint = null;
  let reset = null;
  switch (e.kind) {
    case "room_open":
    case "person_bang":
    // a one-beat "!" (§3.7): the beat holds it
    case "note":
    case "pose_relaxed":
      break;
    case "room_sign":
      s.branchMovedAt = e.height;
      break;
    case "room_badge":
      s.badge = e.level;
      break;
    case "person_enter":
    case "person_respawn": {
      const c = s.characters.get(e.peer);
      if (c === void 0) {
        s.characters.set(e.peer, {
          place: { at: "home", spot: homeSpot(layout, e.peer) },
          pose: "idle",
          lastPublish: null,
          lastDesk: null,
          lastClaimOp: null,
          ghost: false,
          absent: false,
          frozen: null,
          slowedUntil: null,
          rules: false,
          credit: false
        });
      } else {
        Object.assign(c, { absent: false, ghost: false, lastPublish: null, lastDesk: null, lastClaimOp: null });
      }
      reset = actorKey({ peer: e.peer });
      break;
    }
    case "person_exit":
      s.characters.delete(e.peer);
      break;
    case "person_absent":
      character(s, e.peer, (c) => {
        c.absent = true;
      });
      break;
    case "person_ghost":
      character(s, e.peer, (c) => {
        c.ghost = true;
      });
      break;
    case "person_unghost":
      character(s, e.peer, (c) => {
        c.ghost = false;
      });
      break;
    case "person_freeze":
      character(s, e.peer, (c) => {
        c.frozen = e.reasonCode;
      });
      break;
    case "person_thaw":
      character(s, e.peer, (c) => {
        c.frozen = null;
      });
      break;
    case "person_slowed":
      character(s, e.peer, (c) => {
        c.slowedUntil = e.until;
      });
      break;
    case "person_badge":
      if ("peer" in e.actor) {
        const c = s.characters.get(e.actor.peer);
        if (c !== void 0 && e.badge === "rules") c.rules = e.on;
        if (c !== void 0 && e.badge === "credit") c.credit = e.on;
      } else if (e.badge === "health") {
        const p = s.pets.get(e.actor.seat);
        if (p !== void 0 && p.live) p.ssCode = e.on ? e.code : null;
      }
      break;
    case "pet_spawn": {
      const p = s.pets.get(e.seat);
      if (p === void 0) {
        let variant = 0;
        for (const q of s.pets.values()) if (q.owner === e.owner) variant++;
        s.pets.set(e.seat, { place: { at: "behind", peer: e.owner }, pose: "idle", lastPublish: null, lastDesk: null, lastClaimOp: null, owner: e.owner, variant, live: true, ssCode: null });
        reset = actorKey({ seat: e.seat });
      } else if (!p.live) {
        Object.assign(p, { owner: e.owner, live: true, ssCode: null, lastPublish: null, lastDesk: null, lastClaimOp: null });
        reset = actorKey({ seat: e.seat });
      }
      break;
    }
    case "pet_poof": {
      const p = s.pets.get(e.seat);
      if (p !== void 0 && p.live) Object.assign(p, { live: false, ssCode: null, place: { at: "behind", peer: p.owner }, pose: "idle" });
      break;
    }
    case "publish": {
      const st = actorState(s, e.actor);
      if (st !== void 0) {
        st.lastPublish = posOf(e);
        st.lastDesk = e.target;
        reset = actorKey(e.actor);
      }
      touch(s, e.target, e.height);
      for (const d of e.others) touch(s, d, e.height);
      break;
    }
    case "conflict":
      if (e.source === "hold" && e.holdId !== null) s.bangs.set(e.holdId, { on: copyActor2(e.on), desk: e.desk });
      touch(s, e.desk, e.height);
      break;
    case "box":
      if (e.terminal) {
        s.boxes.delete(e.holdId);
        s.bangs.delete(e.holdId);
      } else {
        s.boxes.set(e.holdId, { owner: copyActor2(e.owner), desk: e.desk, holdKind: e.holdKind, residence: e.residence, state: e.state, localOnly: e.localOnly });
      }
      touch(s, e.desk, e.height);
      break;
    case "claim_take":
    case "claim_move": {
      const prev = s.claims.get(e.claimId);
      if (prev !== void 0) {
        dropClaim(s, e.claimId, prev.desk);
        touch(s, prev.desk, e.height);
      }
      const c = {
        seat: e.seat,
        desk: e.desk,
        order: e.order,
        label: e.label === null ? null : { simple: e.label.simple, qualname: e.label.qualname },
        granularity: e.granularity,
        lines: e.lines === null ? null : [e.lines[0], e.lines[1]],
        stale: false,
        reservedFor: prev?.reservedFor ?? null,
        grantee: prev === void 0 || prev.grantee === null ? null : copyActor2(prev.grantee),
        otherRules: e.otherRules,
        at: posOf(e)
      };
      s.claims.set(e.claimId, c);
      listClaim(s, e.claimId, c);
      touch(s, e.desk, e.height);
      const p = s.pets.get(e.seat);
      if (p !== void 0 && p.live) p.lastClaimOp = posOf(e);
      reset = actorKey({ seat: e.seat });
      break;
    }
    case "claim_stale": {
      const c = s.claims.get(e.claimId);
      if (c !== void 0) {
        c.stale = true;
        touch(s, c.desk, e.height);
      }
      break;
    }
    case "claim_release": {
      const c = s.claims.get(e.claimId);
      if (c !== void 0) {
        s.claims.delete(e.claimId);
        dropClaim(s, e.claimId, c.desk);
        touch(s, c.desk, e.height);
      }
      break;
    }
    case "claim_reserve": {
      const c = s.claims.get(e.claimId);
      if (c !== void 0) {
        c.reservedFor = e.request;
        touch(s, c.desk, e.height);
      }
      break;
    }
    case "grant_start":
    case "grant_end": {
      const c = s.claims.get(e.claimId);
      if (c !== void 0) {
        c.grantee = e.kind === "grant_start" ? copyActor2(e.grantee) : null;
        touch(s, c.desk, e.height);
        if (e.kind === "grant_start") {
          hint = { actor: actorKey(e.grantee), kind: "stool", desk: c.desk };
          reset = hint.actor;
        }
      }
      break;
    }
    case "request_open":
      s.requests.set(e.request, { from: copyActor2(e.from), holder: copyActor2(e.holder), desk: e.desk, status: null });
      touch(s, e.desk, e.height);
      hint = { actor: actorKey(e.from), kind: "face", request: e.request };
      reset = hint.actor;
      break;
    case "request_status": {
      const r = s.requests.get(e.request);
      if (r !== void 0 && e.status === "returned") s.requests.delete(e.request);
      else if (r !== void 0) r.status = e.status;
      break;
    }
    case "answer":
      if (e.verb !== "later") s.requests.delete(e.request);
      break;
    case "save":
      for (const d of e.desks) touch(s, d, e.height);
      break;
  }
  settlePlaces(s, layout, hint, reset);
  if (e.kind === "pose_relaxed") {
    const st = actorState(s, e.actor);
    if (st !== void 0) st.pose = "relaxed";
  }
}
var SceneReducer = class {
  s;
  layout;
  last;
  constructor(start, layout) {
    this.s = cloneScene(start);
    this.layout = layout;
    const b = start.beat.at(-1);
    this.last = b === void 0 ? null : posOf(b);
  }
  /**
   * Events in position order: one at or before the last pushed (or the start scene's last beat event), or before the start,
   * throws. Atomic: the event is applied to a copy, which replaces the scene only when the whole event applied.
   */
  push(e) {
    if (this.last !== null && comparePos(e, this.last) <= 0 || comparePos(e, this.s.at) < 0) {
      throw new RangeError(`SceneReducer.push: the event at ${e.height}.${e.sub}.${e.k} is not after ${this.s.at.height}.${this.s.at.sub}.${this.s.at.k}`);
    }
    const next = cloneScene(this.s);
    step(next, e, this.layout());
    this.s = next;
    this.last = posOf(e);
  }
  /** A deep copy. */
  scene() {
    return cloneScene(this.s);
  }
  /**
   * The current scene itself, read only (no copy): push() replaces it by an updated copy and never changes it, so a reference
   * stays the scene it was. For the timeline builder's rows (RowContext.scene, read only); never handed out.
   */
  peek() {
    return this.s;
  }
};
function firstAbove(events, h) {
  let lo = 0, hi = events.length;
  while (lo < hi) {
    const mid = lo + hi >>> 1;
    if (events[mid].height > h) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}
function reduceScene(t, at) {
  const segs = t.segments;
  if (segs.length === 0) return emptyScene(at);
  let i = 0;
  for (let j = 0; j < segs.length; j++) if (segs[j].hs < at.height) i = j;
  const upTo = i + 1 < segs.length ? segs[i + 1].hs : Infinity;
  const s = cloneScene(segs[i].start);
  for (let x = i === 0 ? 0 : firstAbove(t.events, segs[i].hs); x < t.events.length; x++) {
    const e = t.events[x];
    if (e.height > upTo || comparePos(e, at) > 0) break;
    step(s, e, t.layout);
  }
  if (comparePos(at, s.at) > 0) {
    if (at.height !== s.at.height) s.beat = [];
    s.at = posOf(at);
  }
  return s;
}
function isSlowed(c, at) {
  return c.slowedUntil !== null && at.height < c.slowedUntil;
}

// src/viz/model/labels.ts
function phOf(c, status, at) {
  if (status === "left") return "PH_LEFT";
  if (status === "absent") return "PH_PRESUMED_ABSENT";
  if (c !== void 0 && c.frozen !== null) return c.frozen === "PAUSED" ? "PH_PAUSED" : c.frozen === "NOHOOKS" ? "PH_NOT_COORDINATED" : "PH_FROZEN";
  if (c !== void 0 && isSlowed(c, at)) return "PH_SLOWED";
  if (c !== void 0 && c.ghost) return null;
  return "PH_OK";
}

// src/viz/model/looks.ts
import { createHash as createHash2 } from "node:crypto";
var HUE_COUNT = 7;
var LOOK_COUNT = 56;
var LOOK_SALT = Buffer.from("viz-look", "utf8");
var NUL = Buffer.from([0]);
function lookOf(peer) {
  const n = createHash2("sha256").update(Buffer.concat([Buffer.from(peer, "utf8"), NUL, LOOK_SALT])).digest().readUInt32BE(0);
  const l = n % LOOK_COUNT;
  return { hue: l % HUE_COUNT, accessory: Math.floor(l / HUE_COUNT) };
}
function lookTable(peers) {
  const t = /* @__PURE__ */ new Map();
  for (const p of peers) if (!t.has(p)) t.set(p, lookOf(p));
  return t;
}

// src/viz/server/stream.ts
var SSE_MAX_BYTES = 65536;
var RING_EVENTS = 4096;
var RING_MS = 6e5;
var COMMENT_MS = 15e3;
var SSE_BUFFER_MAX = 1048576;
var RING_MAX_BYTES = SSE_BUFFER_MAX;
var LAST_EVENT_ID_RE = /^(0|[1-9][0-9]{0,15})$/;
var JSON_UNSAFE = /[<>&\u{2028}\u{2029}]/gu;
function escapeJson(v) {
  return (JSON.stringify(v) ?? "null").replace(JSON_UNSAFE, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
}
function frameSse(id, p) {
  return `id: ${id}
event: ${p.type}
data: ${escapeJson(p)}

`;
}
var COMMENT = ": \n\n";
function bytes(s) {
  return Buffer.byteLength(s, "utf8");
}
function size(x) {
  return bytes(escapeJson(x));
}
function added(len, count) {
  return len + (count > 0 ? 1 : 0);
}
function comparePos2(a, b) {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}
function groupsOf(p) {
  const groups = p.events.map((e) => ({ event: e, eventLen: size(e), cards: [], cardLens: [], height: e.at[0] }));
  const byPos = /* @__PURE__ */ new Map();
  for (const g of groups) if (g.event !== null) byPos.set(g.event.at.join("."), g);
  for (const c of p.cards) {
    let g = byPos.get(c.at.join(".")) ?? groups.filter((x) => x.event !== null && comparePos2(x.event.at, c.at) <= 0).at(-1) ?? groups[0];
    if (g === void 0) {
      g = { event: null, eventLen: 0, cards: [], cardLens: [], height: c.at[0] };
      groups.push(g);
    }
    g.cards.push(c);
    g.cardLens.push(size(c));
  }
  return groups;
}
function splitTimeline(p, firstId) {
  const groups = groupsOf(p);
  const tickLens = p.ticks.map(size);
  const extras = p.characters.length > 0 || p.pets.length > 0;
  const parts = [];
  let nextTick = 0;
  const open = () => {
    const first = parts.length === 0;
    const empty = { ...p, events: [], cards: [], ticks: [], characters: first ? p.characters : [], pets: first ? p.pets : [] };
    return { events: [], cards: [], ticks: [], first, size: bytes(frameSse(firstId + parts.length, empty)) };
  };
  const carries = (part) => part.events.length + part.cards.length + part.ticks.length > 0 || part.first && extras;
  const probe = (part, g) => {
    let s = part.size;
    if (g.event !== null) s += added(g.eventLen, part.events.length);
    g.cardLens.forEach((l, i) => {
      s += added(l, part.cards.length + i);
    });
    let t = nextTick;
    for (; t < p.ticks.length && p.ticks[t].h <= g.height; t++) s += added(tickLens[t], part.ticks.length + t - nextTick);
    return { size: s, tickEnd: t };
  };
  let cur = open();
  if (cur.size > SSE_MAX_BYTES) return null;
  for (const g of groups) {
    let fit2 = probe(cur, g);
    if (fit2.size > SSE_MAX_BYTES) {
      if (!carries(cur)) return null;
      parts.push(cur);
      cur = open();
      fit2 = probe(cur, g);
      if (fit2.size > SSE_MAX_BYTES) return null;
    }
    if (g.event !== null) cur.events.push(g.event);
    cur.cards.push(...g.cards);
    cur.ticks.push(...p.ticks.slice(nextTick, fit2.tickEnd));
    nextTick = fit2.tickEnd;
    cur.size = fit2.size;
  }
  while (nextTick < p.ticks.length) {
    const s = cur.size + added(tickLens[nextTick], cur.ticks.length);
    if (s <= SSE_MAX_BYTES) {
      cur.ticks.push(p.ticks[nextTick]);
      cur.size = s;
      nextTick++;
    } else {
      if (!carries(cur)) return null;
      parts.push(cur);
      cur = open();
    }
  }
  parts.push(cur);
  const firstHeight2 = p.events[0]?.at[0];
  let h1 = firstHeight2 === void 0 ? p.h1 : Math.min(p.h1, Math.max(0, firstHeight2 - 1));
  return parts.map((part, i) => {
    h1 = i === parts.length - 1 ? p.h1 : Math.min(p.h1, Math.max(h1, part.events.at(-1)?.at[0] ?? h1));
    return {
      type: "timeline",
      room_id: p.room_id,
      h1,
      events: part.events,
      cards: part.cards,
      ticks: part.ticks,
      characters: part.first ? p.characters : [],
      pets: part.first ? p.pets : []
    };
  });
}
function fitSnapshot(p, id) {
  let total = bytes(frameSse(id, { ...p, cards: [], ticks: [] }));
  if (total > SSE_MAX_BYTES) return null;
  let keep = 0;
  for (let i = p.cards.length - 1; i >= 0; i--) {
    const next = total + added(size(p.cards[i]), keep);
    if (next > SSE_MAX_BYTES) break;
    total = next;
    keep++;
  }
  let fit2 = 0;
  for (; fit2 < p.ticks.length; fit2++) {
    const next = total + added(size(p.ticks[fit2]), fit2);
    if (next > SSE_MAX_BYTES) break;
    total = next;
  }
  const snapshot = { ...p, cards: p.cards.slice(p.cards.length - keep), ticks: p.ticks.slice(0, fit2) };
  if (fit2 === p.ticks.length) return [snapshot];
  const rest = { type: "timeline", room_id: p.room_id, h1: p.window.h1, events: [], cards: [], ticks: p.ticks.slice(fit2), characters: [], pets: [] };
  const parts = splitTimeline(rest, id + 1);
  return parts === null ? null : [snapshot, ...parts];
}
var StreamHub = class {
  constructor(clock) {
    this.clock = clock;
  }
  last = 0;
  /** Consecutive ids, oldest first. */
  ring = [];
  /** The UTF-8 bytes of the ring's frames. */
  ringBytes = 0;
  sinks = /* @__PURE__ */ new Set();
  byeFrame = null;
  /** The id of the last reset emitted into the ring (lastReset). */
  resetId = 0;
  /** Assigns the next id(s); a timeline payload over 64 KiB is split between events (never inside one), each part its own id; a
   *  snapshot over 64 KiB keeps as many of its newest cards as fit, then as many of its ticks as still fit, and the ticks left over
   *  follow as tick-only timeline parts with its h1 (fitSnapshot); a layout delta over 64 KiB, or a snapshot whose scene alone (no
   *  cards, no ticks) is over 64 KiB, is replaced by one reset; a single event whose framed message with its card exceeds 64 KiB
   *  (unreachable under R-V50's budgets; pinned by a test) is replaced by one reset — the whole payload, so a page never holds half of
   *  it. */
  publish(p) {
    const id = this.last + 1;
    const whole = frameSse(id, p);
    if (bytes(whole) <= SSE_MAX_BYTES) {
      this.emit(whole, p.type === "reset");
      return;
    }
    const parts = p.type === "timeline" ? splitTimeline(p, id) : p.type === "room_snapshot" ? fitSnapshot(p, id) : null;
    const frames = parts?.map((q, i) => frameSse(id + i, q));
    if (frames === void 0 || frames.some((f) => bytes(f) > SSE_MAX_BYTES)) this.emit(frameSse(id, { type: "reset" }), true);
    else for (const f of frames) this.emit(f);
  }
  /** The id of the last reset this hub emitted into its ring (0 before any): published, or standing in for an oversize payload. A
   *  world whose cursor is below it would make the reloading page replay that reset and reload again (8a final review: the api's
   *  world cache is stale then). The reset attach() writes for an uncovered resume is not one: it never enters the ring. */
  lastReset() {
    return this.resetId;
  }
  /** A resume from `cursor` would replay rather than reset: a whole number ≤ seq at or above the oldest ring id − 1 (resumePoint's
   *  test). A world whose cursor the ring no longer covers is stale (8a final review). */
  covers(cursor) {
    if (!Number.isSafeInteger(cursor) || cursor < 0 || cursor > this.last) return false;
    this.trim();
    const oldest = this.ring[0]?.id ?? this.last + 1;
    return cursor >= oldest - 1;
  }
  /** Valid, ≤ seq and covered by the ring (or no event yet) → replay every later event of every kind, then live; else one reset
   *  (carrying the current sequence; not an event of the ring), then live. The ring holds at most SSE_BUFFER_MAX bytes (R-V72), so a
   *  replay never passes it: a resume whose later events add up to more is older than the ring, and the page reloads /api/v1/world
   *  instead of taking a replay the stream cap would cut (R-V65). Never echoed or logged. */
  attach(out, lastEventId) {
    if (this.byeFrame !== null) {
      out.write(this.byeFrame);
      out.end();
      return;
    }
    const from = this.resumePoint(lastEventId);
    if (from === null) out.write(frameSse(this.last, { type: "reset" }));
    else for (const e of this.ring) if (e.id > from) out.write(e.frame);
    this.sinks.add(out);
    out.onClose(() => this.sinks.delete(out));
  }
  /** ': \n\n' to every sink (the 15 s timer). */
  comment() {
    for (const s of this.sinks) s.write(COMMENT);
  }
  /** bye to every sink, then end; a stream attached later gets bye at once. */
  close() {
    if (this.byeFrame !== null) return;
    const bye = frameSse(this.last + 1, { type: "bye" });
    this.emit(bye);
    this.byeFrame = bye;
    const sinks = [...this.sinks];
    this.sinks.clear();
    for (const s of sinks) s.end();
  }
  seq() {
    return this.last;
  }
  /** Open streams (the idle exit). */
  open() {
    return this.sinks.size;
  }
  resumePoint(lastEventId) {
    if (lastEventId === void 0 || !LAST_EVENT_ID_RE.test(lastEventId)) return null;
    const n = Number(lastEventId);
    return this.covers(n) ? n : null;
  }
  /** Records a frame framed with the next id and writes it to every sink; `reset`: the frame is a reset (lastReset). */
  emit(frame, reset = false) {
    const id = ++this.last;
    if (reset) this.resetId = id;
    const entry = { id, mono: this.clock.monoMs(), frame, bytes: bytes(frame) };
    this.ring.push(entry);
    this.ringBytes += entry.bytes;
    this.trim();
    for (const s of this.sinks) s.write(frame);
  }
  /** Drops the oldest entries past 4,096 events, older than 10 min (Δmono) or past RING_MAX_BYTES (1 MiB) of frames. */
  trim() {
    const now = this.clock.monoMs();
    let drop = 0;
    let dropped = 0;
    const over = () => {
      const e = this.ring[drop];
      return this.ring.length - drop > RING_EVENTS || now - e.mono > RING_MS || this.ringBytes - dropped > RING_MAX_BYTES;
    };
    while (drop < this.ring.length && over()) dropped += this.ring[drop++].bytes;
    if (drop > 0) {
      this.ring.splice(0, drop);
      this.ringBytes -= dropped;
    }
  }
};

// src/viz/server/project.ts
var PEER_HANDLE = 6;
var SEAT_HANDLE = 6;
var SHORT_ID = 8;
function lcp(a, b) {
  const n = Math.min(a.length, b.length);
  let i = 0;
  while (i < n && a.charCodeAt(i) === b.charCodeAt(i)) i++;
  return i;
}
var IdSpace = class {
  // digests, ascending UTF-16 order
  constructor(base, digest, onCollision) {
    this.base = base;
    this.digest = digest;
    this.onCollision = onCollision;
  }
  digestOf = /* @__PURE__ */ new Map();
  // id → digest
  lengthOf = /* @__PURE__ */ new Map();
  // digest → handle length
  sorted = [];
  handle(id) {
    let d = this.digestOf.get(id);
    if (d === void 0) {
      d = this.digest(id);
      this.digestOf.set(id, d);
      if (!this.lengthOf.has(d)) this.insert(d);
    }
    return d.slice(0, this.lengthOf.get(d));
  }
  insert(d) {
    let lo = 0;
    let hi = this.sorted.length;
    while (lo < hi) {
      const mid = lo + hi >>> 1;
      if (this.sorted[mid] < d) lo = mid + 1;
      else hi = mid;
    }
    const neighbours = [this.sorted[lo - 1], this.sorted[lo]];
    this.sorted.splice(lo, 0, d);
    let need = this.base;
    for (const o of neighbours) {
      if (o === void 0) continue;
      const len = lcp(d, o) + 1;
      need = Math.max(need, len);
      const cur = this.lengthOf.get(o);
      if (len > cur) {
        this.lengthOf.set(o, len);
        if (o.slice(0, cur) !== o.slice(0, len)) this.onCollision();
      }
    }
    this.lengthOf.set(d, need);
  }
};
var seatDigest = (seat) => base32c(createHash3("sha256").update(seat, "utf8").digest());
function createHandleTable() {
  let collided = false;
  const flag = () => {
    collided = true;
  };
  const peers = new IdSpace(PEER_HANDLE, (p) => p, flag);
  const seats = new IdSpace(SEAT_HANDLE, seatDigest, flag);
  const shorts = new IdSpace(SHORT_ID, (id) => id, flag);
  return {
    peer: (p) => peers.handle(p),
    seat: (s) => seats.handle(s),
    shortId: (id) => shorts.handle(id),
    takeCollision: () => {
      const c = collided;
      collided = false;
      return c;
    }
  };
}
var CAP_OF = Object.freeze({
  name: "name",
  label: "label",
  path: "path",
  plaque: "plaque",
  branch: "branch",
  room: "room",
  caption: "caption",
  version: "version",
  sign: "path",
  note: "note",
  card: "card",
  tooltip: "tooltip"
});
var VALID_LABEL = /^[\p{L}\p{M}\p{N}_.:#<>,$@[\]()-]{1,200}$/u;
function vizText(kind, raw) {
  if (kind === "path" && !validPathSyntax(raw)) return "?";
  if (kind === "label" && !VALID_LABEL.test(raw)) return "?";
  return cap(sanitize(raw, "viz"), CAP_OF[kind]);
}
function vizCode(set, raw, fallback) {
  return raw !== null && set.has(raw) ? raw : fallback;
}
var PATHS_MAX_BYTES = 16384;
function servedPaths(paths) {
  const out = [];
  let size2 = 2;
  for (const p of paths) {
    const s = vizText("path", p);
    const add2 = Buffer.byteLength(escapeJson(s), "utf8") + (out.length > 0 ? 1 : 0);
    if (size2 + add2 > PATHS_MAX_BYTES) break;
    out.push(s);
    size2 += add2;
  }
  return out;
}
var EVENT_KINDS = /* @__PURE__ */ new Set(["K1", "K2", "K3", "K4", "K5", "K6", "K7", "breach", "freeze", "unfreeze", "incident", "nonretryable", "health"]);
var HOLD_KINDS = /* @__PURE__ */ new Set(["PATCH", "PIN", "INCOMING"]);
var HOLD_RESIDENCES = /* @__PURE__ */ new Set(["ON_DISK", "OFF_DISK"]);
var HOLD_STATES = /* @__PURE__ */ new Set(["ACTIVE", "CONFLICTED", "PARKED", "SUBSUMED", "GONE", "RESOLVED_PUBLISH", "RESOLVED_DISCARD"]);
var HOLD_OFFERS = /* @__PURE__ */ new Set(["none", "pending_leftover", "offered", "accepted", "returned"]);
var REQUEST_STATUSES = /* @__PURE__ */ new Set(["asked", "queued_until_turn_end", "awaiting_human", "undeliverable", "returned"]);
var ROOM_BADGES = /* @__PURE__ */ new Set([
  "UI_VIZ_VERSION_SKEW",
  "UI_VIZ_NEWER_PROTOCOL",
  "UI_VIZ_CHECKPOINT_MISMATCH",
  "UI_VIZ_INCIDENT_FROZEN",
  "UI_VIZ_NO_BOARD"
]);
var CAPTION_CODES = new Set(DEMO_CAPTION_CODES);
var DETAIL_SETS = /* @__PURE__ */ new Map([
  ["UI_VIZ_CARD_FREEZE", [FREEZE_REASON_CODES]],
  ["UI_VIZ_CARD_HEALTH", [HEALTH_REASON_CODES, SS_CODES]],
  ["UI_VIZ_CARD_SLOWED", [HEALTH_REASON_CODES]],
  ["UI_VIZ_CARD_BOARD_FULL", [HEALTH_REASON_CODES]],
  ["UI_VIZ_CARD_NONRETRYABLE", [PUBLISH_PAUSE_CODES]]
]);
var SEGMENTER3 = new Intl.Segmenter("en", { granularity: "grapheme" });
var TAG_SEP = " · ";
var ELLIPSIS2 = "…";
var HANDLE_LOOKALIKE = /[\s.\u{B7}\u{2022}-]+[0-9a-f]{6,}$/u;
var INVISIBLE = new RegExp("\\p{Default_Ignorable_Code_Point}", "gu");
var HANGUL_FILLER = /[\u{115F}\u{1160}\u{3164}\u{FFA0}]/gu;
function shownName(display) {
  if (display === null || !validName(display)) return null;
  const s = sanitize(display, "viz");
  return s.replace(INVISIBLE, "").trim() === "" ? null : s;
}
function cutGraphemes(s, n, units) {
  const gs = Array.from(SEGMENTER3.segment(s), (x) => x.segment);
  if (gs.length <= n && s.length <= units) return s;
  let out = "";
  for (let i = 0; i < gs.length && i < n - 1 && out.length + gs[i].length <= units - 1; i++) out += gs[i];
  return n > 0 && units > 0 ? out + ELLIPSIS2 : "";
}
function nameTag(display, handle, collide) {
  const shown = shownName(display);
  if (shown === null) return `peer-${handle}`;
  const tag = cap(shown, "name");
  if (!collide) return tag;
  const rest = TAG_SEP.length + handle.length;
  return `${cutGraphemes(tag, Math.max(0, VIZ_CAPS.name - rest), Math.max(0, VIZ_RAW_UNITS.name - rest))}${TAG_SEP}${handle}`;
}
var comparisonForm = (s) => s.replace(INVISIBLE, "").normalize("NFKC").replace(INVISIBLE, "").toLowerCase().replace(/\s+/gu, " ").trim();
var nameKeys = (shown) => {
  const removed = comparisonForm(shown);
  const spaced = comparisonForm(shown.replace(HANGUL_FILLER, " "));
  return spaced === removed ? [removed] : [removed, spaced];
};
function tagCollisions(peers, looks) {
  const out = /* @__PURE__ */ new Set();
  const groups = /* @__PURE__ */ new Map();
  const join4 = (key, p) => {
    const g = groups.get(key);
    if (g === void 0) groups.set(key, [p]);
    else g.push(p);
  };
  for (const [p, { display }] of peers) {
    const look = looks.get(p) ?? lookOf(p);
    join4(`look:${look.hue}:${look.accessory}`, p);
    const shown = shownName(display);
    if (shown === null) continue;
    for (const key of nameKeys(shown)) {
      if (HANDLE_LOOKALIKE.test(key)) out.add(p);
      join4(`name:${key}`, p);
    }
    for (const key of nameKeys(cap(shown, "name"))) join4(`tag:${key}`, p);
  }
  for (const g of groups.values()) if (g.length > 1) for (const p of g) out.add(p);
  return out;
}
var pos = (p) => [p.height, p.sub, p.k];
var posOrNull = (p) => p === null ? null : pos(p);
var actorVM = (a, h) => "peer" in a ? { peer: h.peer(a.peer) } : { seat: h.seat(a.seat) };
var actorOrNull = (a, h) => a === null ? null : actorVM(a, h);
var lineVM = (l, h) => "actor" in l ? { actor: actorVM(l.actor, h) } : { claimId: h.shortId(l.claimId) };
var labelVM = (l) => l === null ? null : { simple: vizText("label", l.simple), qualname: vizText("label", l.qualname) };
var noteVM = (n) => n === null ? null : vizText("note", n);
var linesVM = (l) => l === null ? null : [l[0], l[1]];
var byKey = (entries) => entries.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
var badgeCode = (a, code) => vizCode("peer" in a ? HEALTH_REASON_CODES : SS_CODES, code, null);
function projectEvent(e, h) {
  const at = pos(e);
  const seed = e.seed;
  switch (e.kind) {
    case "room_open":
      return { at, seed, kind: e.kind };
    case "room_sign":
      return { at, seed, kind: e.kind, sign: e.sign };
    case "room_badge":
      return { at, seed, kind: e.kind, level: e.level };
    case "person_enter":
    case "person_respawn":
    case "person_exit":
    case "person_thaw":
    case "person_absent":
    case "person_ghost":
    case "person_unghost":
      return { at, seed, kind: e.kind, peer: h.peer(e.peer) };
    case "person_freeze":
      return { at, seed, kind: e.kind, peer: h.peer(e.peer), reasonCode: vizCode(FREEZE_REASON_CODES, e.reasonCode, "?") };
    case "person_slowed":
      return { at, seed, kind: e.kind, peer: h.peer(e.peer), until: e.until };
    case "person_bang":
      return { at, seed, kind: e.kind, peer: h.peer(e.peer), bang: e.bang };
    case "person_badge":
      return { at, seed, kind: e.kind, actor: actorVM(e.actor, h), badge: e.badge, on: e.on, code: badgeCode(e.actor, e.code) };
    case "pet_spawn":
    case "pet_poof":
      return { at, seed, kind: e.kind, seat: h.seat(e.seat), owner: h.peer(e.owner) };
    case "pose_relaxed":
      return { at, seed, kind: e.kind, actor: actorVM(e.actor, h) };
    case "publish":
      return {
        at,
        seed,
        kind: e.kind,
        actor: actorVM(e.actor, h),
        target: e.target,
        others: [...e.others],
        paths: servedPaths(e.paths),
        n: e.n,
        state: e.state,
        checks: e.checks,
        origin: e.origin
      };
    case "conflict":
      return {
        at,
        seed,
        kind: e.kind,
        conflict: e.conflict,
        source: e.source,
        on: actorVM(e.on, h),
        desk: e.desk,
        holdId: e.holdId === null ? null : h.shortId(e.holdId),
        cid: e.cid,
        eventKind: vizCode(EVENT_KINDS, e.eventKind, null),
        line: e.line === null ? null : lineVM(e.line, h)
      };
    case "box":
      return {
        at,
        seed,
        kind: e.kind,
        holdId: h.shortId(e.holdId),
        owner: actorVM(e.owner, h),
        holdKind: vizCode(HOLD_KINDS, e.holdKind, "?"),
        residence: vizCode(HOLD_RESIDENCES, e.residence, "?"),
        state: vizCode(HOLD_STATES, e.state, "?"),
        offer: vizCode(HOLD_OFFERS, e.offer, "?"),
        desk: e.desk,
        localOnly: e.localOnly,
        terminal: e.terminal
      };
    case "claim_take":
    case "claim_move":
      return {
        at,
        seed,
        kind: e.kind,
        claimId: h.shortId(e.claimId),
        seat: h.seat(e.seat),
        desk: e.desk,
        order: e.order,
        label: labelVM(e.label),
        granularity: e.granularity,
        lines: linesVM(e.lines),
        otherRules: e.otherRules
      };
    case "claim_stale":
      return { at, seed, kind: e.kind, claimId: h.shortId(e.claimId) };
    case "claim_release":
      return { at, seed, kind: e.kind, claimId: h.shortId(e.claimId), reason: e.reason };
    case "claim_reserve":
      return { at, seed, kind: e.kind, claimId: h.shortId(e.claimId), request: e.request, requester: actorVM(e.requester, h) };
    case "grant_start":
    case "grant_end":
      return { at, seed, kind: e.kind, claimId: h.shortId(e.claimId), grantee: actorVM(e.grantee, h) };
    case "request_open":
      return {
        at,
        seed,
        kind: e.kind,
        request: e.request,
        from: actorVM(e.from, h),
        holder: actorVM(e.holder, h),
        desk: e.desk,
        requestKind: e.requestKind,
        estMinutes: e.estMinutes,
        attempt: e.attempt,
        note: noteVM(e.note)
      };
    case "request_status":
      return { at, seed, kind: e.kind, request: e.request, holder: actorVM(e.holder, h), status: e.status };
    case "answer":
      return { at, seed, kind: e.kind, request: e.request, holder: actorVM(e.holder, h), verb: e.verb, by: e.by, note: noteVM(e.note) };
    case "note": {
      const t = e.target;
      const target = t === null ? null : "claimId" in t ? { claimId: h.shortId(t.claimId) } : { request: t.request };
      return { at, seed, kind: e.kind, actor: actorVM(e.actor, h), target, text: vizText("note", e.text) };
    }
    case "save":
      return { at, seed, kind: e.kind, peer: h.peer(e.peer), desks: [...e.desks] };
  }
}
function placeVM(p, h) {
  switch (p.at) {
    case "home":
      return { at: "home", spot: p.spot };
    case "chair":
    case "stool":
    case "beside":
      return { at: p.at, desk: p.desk };
    case "visitor":
      return { at: "visitor", desk: p.desk, tile: p.tile };
    case "facing":
      return { at: "facing", actor: actorVM(p.actor, h), desk: p.desk };
    case "behind":
      return { at: "behind", peer: h.peer(p.peer) };
  }
}
var stateVM = (s, h) => ({
  place: placeVM(s.place, h),
  pose: s.pose,
  lastPublish: posOrNull(s.lastPublish),
  lastDesk: s.lastDesk,
  lastClaimOp: posOrNull(s.lastClaimOp)
});
function projectScene(s, h) {
  return {
    at: pos(s.at),
    badge: s.badge,
    branchMovedAt: s.branchMovedAt,
    characters: byKey([...s.characters].map(([p, c]) => [h.peer(p), {
      ...stateVM(c, h),
      ghost: c.ghost,
      absent: c.absent,
      frozen: c.frozen === null ? null : vizCode(FREEZE_REASON_CODES, c.frozen, "?"),
      slowedUntil: c.slowedUntil,
      rules: c.rules,
      credit: c.credit
    }])),
    pets: byKey([...s.pets].map(([seat, p]) => [h.seat(seat), {
      ...stateVM(p, h),
      owner: h.peer(p.owner),
      variant: p.variant,
      live: p.live,
      ssCode: vizCode(SS_CODES, p.ssCode, null)
    }])),
    desks: [...s.desks].map(([d, ds]) => [d, {
      lastEvent: ds.lastEvent,
      chair: actorOrNull(ds.chair, h),
      visitors: ds.visitors.map((a) => actorVM(a, h)),
      more: ds.more,
      claims: ds.claims.map((id) => h.shortId(id))
    }]).sort(([a], [b]) => a - b),
    claims: byKey([...s.claims].map(([id, c]) => [h.shortId(id), {
      seat: h.seat(c.seat),
      desk: c.desk,
      order: c.order,
      label: labelVM(c.label),
      granularity: c.granularity,
      lines: linesVM(c.lines),
      stale: c.stale,
      reservedFor: c.reservedFor,
      grantee: actorOrNull(c.grantee, h),
      otherRules: c.otherRules,
      at: pos(c.at)
    }])),
    requests: byKey([...s.requests].map(([id, r]) => [id, {
      from: actorVM(r.from, h),
      holder: actorVM(r.holder, h),
      desk: r.desk,
      status: vizCode(REQUEST_STATUSES, r.status, null)
    }])),
    boxes: byKey([...s.boxes].map(([id, b]) => [h.shortId(id), {
      owner: actorVM(b.owner, h),
      desk: b.desk,
      holdKind: vizCode(HOLD_KINDS, b.holdKind, "?"),
      residence: vizCode(HOLD_RESIDENCES, b.residence, "?"),
      state: vizCode(HOLD_STATES, b.state, "?"),
      localOnly: b.localOnly
    }])),
    bangs: byKey([...s.bangs].map(([id, b]) => [h.shortId(id), { on: actorVM(b.on, h), desk: b.desk }])),
    beat: s.beat.map((e) => projectEvent(e, h))
  };
}
var DISPLAY_ID_KEPT = /^[RC][0-9A-HJKMNP-TV-Z]{8}$/;
function projectCard(c, nowMono, h) {
  const k = c.card;
  const detailSets = DETAIL_SETS.get(k.code) ?? [];
  return {
    id: k.id,
    at: pos(k.at),
    group: k.group,
    code: k.code,
    actor: actorOrNull(k.actor, h),
    target: actorOrNull(k.target, h),
    paths: servedPaths(k.paths),
    n: k.n,
    desks: [...k.desks],
    displayId: k.displayId === null ? null : DISPLAY_ID_KEPT.test(k.displayId) ? k.displayId : h.shortId(k.displayId),
    parent: k.parent,
    label: k.label === null ? null : vizText("label", k.label),
    text: noteVM(k.text),
    detail: k.detail === null ? null : detailSets.some((s) => s.has(k.detail)) ? k.detail : "?",
    seen_ms: c.foldedAt === null ? null : Math.max(0, nowMono - c.foldedAt)
  };
}
var unescapeKey = (key) => key.split("/").map((seg) => seg.startsWith(":") ? seg.slice(1) : seg).join("/");
var zoneVM = (z) => ({ index: z.index, sign: vizText("sign", unescapeKey(z.key)), cells: [...z.cells] });
function deskVM(d) {
  const plaque = plaqueOf(d);
  return {
    ordinal: d.ordinal,
    kind: d.kind,
    zone: d.zone,
    cell: d.cell,
    slot: d.slot,
    plaque: plaque === null ? null : vizText("plaque", plaque),
    path: d.path === null ? null : vizText("path", d.path),
    lockbox: d.lockbox,
    first: d.first
  };
}
function projectLayout(l, h) {
  return { version: l.version, zones: l.zones.map(zoneVM), desks: l.desks.map(deskVM), homeOrder: l.homeOrder.map((p) => h.peer(p)) };
}
function projectLayoutDelta(d, h) {
  return { from_version: d.fromVersion, version: d.version, zones: d.zones.map(zoneVM), desks: d.desks.map(deskVM), homeOrder: d.homeOrder.map((p) => h.peer(p)) };
}
function projectOverlay(o, h) {
  if (o === null) return null;
  return {
    state: vizCode(STATUS_STATES, o.state, "?"),
    freeze_reasons: o.freezeReasons.filter((r) => FREEZE_REASON_CODES.has(r)),
    publish_pause: vizCode(PUBLISH_PAUSE_CODES, o.publishPause, null),
    down: o.down,
    unreadable: o.unreadable,
    offline_min: o.offlineMin === null || !Number.isFinite(o.offlineMin) ? null : Math.max(0, Math.floor(o.offlineMin)),
    holds: o.holds,
    incoming: o.incoming,
    ready: o.ready,
    you: o.you === null ? null : h.peer(o.you)
  };
}
function characterBadges(c) {
  if (c === void 0) return [];
  const on = [];
  if (c.rules) on.push("UI_VIZ_BADGE_RULES");
  if (c.credit) on.push("UI_VIZ_BADGE_CREDIT");
  return on.filter((b) => CHARACTER_BADGES.has(b));
}
function projectCharacters(room, only, h) {
  const collide = tagCollisions(room.peers, room.looks);
  const out = [];
  for (const [p, info] of room.peers) {
    if (only !== null && !only.has(p)) continue;
    const handle = h.peer(p);
    const look = room.looks.get(p) ?? lookOf(p);
    const c = room.scene?.characters.get(p);
    out.push({
      handle,
      name: nameTag(info.display, handle, collide.has(p)),
      hue: look.hue,
      accessory: look.accessory,
      ph: vizCode(PH_CODES, phOf(c, info.status, room.at), null),
      version: vizText("version", info.pluginVersion),
      badges: characterBadges(c)
    });
  }
  return out.sort((a, b) => a.handle < b.handle ? -1 : a.handle > b.handle ? 1 : 0);
}
function projectPets(pets, h) {
  return [...pets].map(([s, p]) => ({ seat: h.seat(s), owner: h.peer(p.owner), live: p.live, ss: vizCode(SS_CODES, p.ssCode, null), variant: p.variant })).sort((a, b) => a.seat < b.seat ? -1 : a.seat > b.seat ? 1 : 0);
}
var ticksVM = (ticks) => ticks.map((t) => ({ h: t.h, glyph: t.glyph }));
function projectRoomHeader(m) {
  return {
    room_id: m.spec.id,
    label: vizText("room", m.spec.label),
    branch: vizText("branch", m.spec.branch),
    gone: m.gone,
    badges: m.badges.filter((b) => ROOM_BADGES.has(b)),
    unknown: m.unknown
  };
}
function projectRoom(m, nowMono, h) {
  return {
    ...projectRoomHeader(m),
    window: { h0: m.window.h0, h1: m.window.h1 },
    overlay: projectOverlay(m.overlay, h),
    layout: projectLayout(m.layout, h),
    looks: byKey([...m.looks].map(([p, l]) => [h.peer(p), { hue: l.hue, accessory: l.accessory }])),
    characters: projectCharacters({ peers: m.peers, looks: m.looks, scene: m.scene, at: m.scene.at }, null, h),
    pets: projectPets(m.pets, h),
    scene: projectScene(m.scene, h),
    cards: m.cards.map((c) => projectCard(c, nowMono, h)),
    ticks: ticksVM(m.ticks)
  };
}
function projectDelta(d, nowMono, h) {
  const out = [];
  if (d.layout !== null) out.push({ type: "layout", room_id: d.roomId, layout: projectLayoutDelta(d.layout, h) });
  const at = d.scene?.at ?? { height: d.window.h1, sub: 0, k: 0 };
  const characters = projectCharacters({ peers: d.peers, looks: new Map([...d.peers.keys()].map((p) => [p, lookOf(p)])), scene: d.scene, at }, null, h);
  const pets = projectPets(d.pets, h);
  const cards = d.cards.map((c) => projectCard(c, nowMono, h));
  const ticks = ticksVM(d.ticks);
  if (d.kind === "timeline") {
    out.push({ type: "timeline", room_id: d.roomId, h1: d.window.h1, events: d.events.map((e) => projectEvent(e, h)), cards, ticks, characters, pets });
  } else {
    if (d.scene === null) throw new TypeError("projectDelta: a snapshot delta carries the scene at its tip");
    out.push({ type: "room_snapshot", room_id: d.roomId, window: { h0: d.window.h0, h1: d.window.h1 }, scene: projectScene(d.scene, h), cards, ticks, characters, pets });
  }
  return out;
}
function projectPage(p, nowMono, h) {
  return {
    room_id: p.roomId,
    from: p.from,
    to: p.to,
    scene: projectScene(p.scene, h),
    events: p.events.map((e) => projectEvent(e, h)),
    cards: p.cards.map((c) => projectCard(c, nowMono, h)),
    layout: p.layout === null ? null : projectLayoutDelta(p.layout, h)
  };
}
function projectWorld(rooms, cursor, demo, captions, nowMono, h) {
  const served = rooms.map((m) => projectRoom(demo ? { ...m, overlay: null } : m, nowMono, h));
  const ids = new Set(served.map((r) => r.room_id));
  const caps = !demo ? [] : captions.filter((c) => ids.has(c.room)).map((c) => ({
    room_id: c.room,
    height: c.height,
    code: vizCode(CAPTION_CODES, c.code, null),
    text: c.text === null ? null : vizText("caption", c.text)
  }));
  return { v: 1, cursor, demo, rooms: served, captions: caps };
}

// src/viz/server/vizLog.ts
import path from "node:path";

// src/viz/server/clockTimer.ts
var MAX_TIMER_MS = 2147483647;
function clockTimer(clock, ms, fn) {
  const due = clock.monoMs() + ms;
  let live = true;
  let handle = null;
  const wake = () => {
    handle = null;
    if (!live) return;
    const left = due - clock.monoMs();
    if (left > 0) {
      handle = setTimeout(() => {
        wake();
      }, Math.min(Math.ceil(left), MAX_TIMER_MS));
      handle.unref();
      return;
    }
    live = false;
    fn();
  };
  handle = setTimeout(() => {
    wake();
  }, Math.min(Math.max(1, Math.ceil(ms)), MAX_TIMER_MS));
  handle.unref();
  return {
    cancel: () => {
      live = false;
      if (handle !== null) clearTimeout(handle);
      handle = null;
    }
  };
}

// src/viz/server/vizLog.ts
var LOG_ROTATE_BYTES = 1e7;
var LOG_FILES = 5;
var LOG_KEEP_MS = 12096e5;
var SEC_WINDOW_MS = 6e4;
var INSTANCE_RE = /^[0-9A-HJKMNP-TV-Z]{8}$/;
var ROOM_ID_RE = /^r[0-9A-HJKMNP-TV-Z]{8}$/;
var ERRNO_RE = /^E[A-Z0-9]{2,15}$/;
var ERROR_CODE_RE = /^(E[A-Z0-9]{2,15}|ERR_[A-Z0-9_]{1,60}|HPE_[A-Z0-9_]{1,40})$/;
var KEY_RE = /^[a-z][A-Za-z0-9_]{0,31}$/;
var RESERVED_KEYS = /* @__PURE__ */ new Set(["t", "code"]);
var LOG_FILE_RE = /^viz-.*\.jsonl$/;
var MAX_FRAMES = 20;
var FN_MAX = 128;
var DROPPED_CODE = "VIZ_LOG_DROPPED";
function isRegistryCode(s) {
  return ALL_VIZ_CODES.has(s) || REASON_CODES.has(s);
}
function refuse2(what) {
  throw new TypeError(`vizLog: ${what} is not allowed in a log line`);
}
function checkCode(code) {
  if (typeof code !== "string" || !isRegistryCode(code) || code === DROPPED_CODE) refuse2("the code");
}
function checkParam(key, v) {
  if (!KEY_RE.test(key) || RESERVED_KEYS.has(key)) refuse2("a parameter name");
  if (v === null || typeof v === "boolean") return v;
  if (typeof v === "number") {
    if (!Number.isFinite(v)) refuse2("a non-finite number");
    return v;
  }
  if (typeof v === "string" && (isRegistryCode(v) || ROOM_ID_RE.test(v) || ERRNO_RE.test(v))) return v;
  return refuse2("a parameter value");
}
function lineOf(t, code, params) {
  checkCode(code);
  const line = { t, code };
  if (params !== void 0) for (const [k, v] of Object.entries(params)) line[k] = checkParam(k, v);
  return line;
}
function errorCodeOf(err) {
  const c = typeof err === "object" && err !== null ? err.code : void 0;
  return typeof c === "string" && ERROR_CODE_RE.test(c) ? c : null;
}
var FRAME_RE = /^\s*at (?:(.*?) \()?(.*?):(\d+):(\d+)\)?$/;
var FN_UNSAFE = /[^\p{L}\p{N}_$.<>[\] ]/gu;
var BASENAME_RE = /^[A-Za-z0-9_.-]{1,64}$/;
function basename(file) {
  const b = file.slice(Math.max(file.lastIndexOf("/"), file.lastIndexOf("\\")) + 1);
  return BASENAME_RE.test(b) ? b : "?";
}
function stackFrames(err) {
  if (!(err instanceof Error) || typeof err.stack !== "string") return [];
  const header = Error.prototype.toString.call(err);
  if (!err.stack.startsWith(header) || err.stack.length > header.length && err.stack[header.length] !== "\n") return [];
  const out = [];
  for (const text of err.stack.slice(header.length).split("\n")) {
    if (out.length === MAX_FRAMES) break;
    const m = FRAME_RE.exec(text);
    if (m === null) continue;
    const name = (m[1] ?? "").replace(FN_UNSAFE, "?").slice(0, FN_MAX);
    const fn = name === "" ? `(${basename(m[2] ?? "")})` : `${name} (${basename(m[2] ?? "")})`;
    out.push({ fn, line: Number(m[3]), col: Number(m[4]) });
  }
  return out;
}
function lineBytes(line) {
  return Buffer.from(`${sanitize(JSON.stringify(line), "log")}
`, "utf8");
}
function fileName(instance, n) {
  return `viz-${instance}-${n}.jsonl`;
}
function hasCode2(e, code) {
  return typeof e === "object" && e !== null && e.code === code;
}
var STAGED = 0;
var SHIFT = [
  ...Array.from({ length: LOG_FILES - 2 }, (_, i) => [LOG_FILES - 1 - i, LOG_FILES - i]),
  [STAGED, 2]
];
var LOG_HOLD_BYTES = 2 * LOG_ROTATE_BYTES;
var FileVizLog = class {
  constructor(fs, clock, dir, instance, size2) {
    this.fs = fs;
    this.clock = clock;
    this.dir = dir;
    this.instance = instance;
    this.size = size2;
  }
  sec = /* @__PURE__ */ new Map();
  queue = Promise.resolve();
  /** The next SHIFT step of a rotation that stopped at a failed rename; null when no rotation is pending. */
  shiftAt = null;
  /** Lines dropped since -1 reached LOG_HOLD_BYTES (R-V67); written as one VIZ_LOG_DROPPED marker once the rotation resumes. */
  dropped = 0;
  write(code, params) {
    this.enqueue(lineOf(this.now(), code, params));
  }
  security(code) {
    const now = this.now();
    if (code === "SEC_VIZ_LAUNCH_REUSED") {
      this.enqueue({ ...lineOf(now, code, void 0), count: 1 });
      return;
    }
    const open = this.sec.get(code);
    if (open !== void 0 && now - open.start < SEC_WINDOW_MS) {
      open.count += 1;
      return;
    }
    if (open !== void 0) this.closeWindow(code, open);
    const w = { start: now, count: 1, timer: clockTimer(this.clock, SEC_WINDOW_MS, () => this.closeWindow(code, w)) };
    this.sec.set(code, w);
  }
  error(code, err) {
    this.enqueue({ ...lineOf(this.now(), code, void 0), err: errorCodeOf(err), frames: stackFrames(err) });
  }
  async flush() {
    for (const [code, w] of [...this.sec]) this.closeWindow(code, w);
    await this.queue;
  }
  /** Writes a window's one line and forgets it; a window already closed (a stale timer) writes nothing. */
  closeWindow(code, w) {
    if (this.sec.get(code) !== w) return;
    w.timer.cancel();
    this.sec.delete(code);
    this.enqueue({ ...lineOf(w.start, code, void 0), count: w.count });
  }
  now() {
    return Math.round(this.clock.monoMs());
  }
  enqueue(line) {
    const bytes2 = lineBytes(line);
    this.queue = this.queue.then(() => this.append(bytes2)).catch(() => void 0);
  }
  file(n) {
    return path.join(this.dir, fileName(this.instance, n));
  }
  /** A pending shift resumes first; a line that would pass 10 MB rotates first. Whatever the rotation's outcome, the line is appended
   *  to -1 — past 10 MB while the rotation or the shift is blocked, and the next line past the limit retries — up to LOG_HOLD_BYTES
   *  (R-V67). Past that, lines are dropped and counted until a rotation empties -1; the first line written then is preceded, in the
   *  same append, by one VIZ_LOG_DROPPED{n} marker. */
  async append(bytes2) {
    if (this.shiftAt !== null) await this.shift();
    if (this.shiftAt === null && this.size > 0 && this.size + bytes2.length > LOG_ROTATE_BYTES) await this.rotate();
    const out = this.dropped > 0 ? Buffer.concat([lineBytes({ t: this.now(), code: DROPPED_CODE, n: this.dropped }), bytes2]) : bytes2;
    if (this.dropped > 0 && this.size > LOG_ROTATE_BYTES || this.size + out.length > LOG_HOLD_BYTES) {
      this.dropped += 1;
      return;
    }
    await this.fs.appendFile(this.file(1), out);
    this.size += out.length;
    this.dropped = 0;
  }
  /** -1 is first renamed to the staging name; only then are the archives shifted (SHIFT), so a -1 held by another process (the
   *  rename fails: on Windows a rename of a file another process holds open fails, W3) skips the rotation with no archive renamed or
   *  deleted. Only this instance's files are named. */
  async rotate() {
    try {
      await this.fs.rename(this.file(1), this.file(STAGED));
    } catch (e) {
      if (hasCode2(e, "ENOENT")) this.size = 0;
      return;
    }
    this.size = 0;
    this.shiftAt = 0;
    await this.shift();
  }
  /** Runs the pending SHIFT from its next step; a rename that fails (other than ENOENT: nothing to move) stops it at that step. */
  async shift() {
    while (this.shiftAt !== null && this.shiftAt < SHIFT.length) {
      const [from, to] = SHIFT[this.shiftAt];
      try {
        await this.fs.rename(this.file(from), this.file(to));
      } catch (e) {
        if (!hasCode2(e, "ENOENT")) return;
      }
      this.shiftAt += 1;
    }
    this.shiftAt = null;
  }
};
async function openVizLog(o) {
  if (!INSTANCE_RE.test(o.instance)) refuse2("the instance id");
  await o.fs.mkdirp(o.dir, 448);
  const current = await o.fs.lstat(path.join(o.dir, fileName(o.instance, 1)));
  return new FileVizLog(o.fs, o.clock, o.dir, o.instance, current?.isFile === true ? current.size : 0);
}
async function cleanupVizLogs(fs, clock, dir) {
  let names;
  try {
    names = await fs.readdir(dir);
  } catch (e) {
    if (hasCode2(e, "ENOENT") || hasCode2(e, "ENOTDIR")) return 0;
    throw e;
  }
  let deleted = 0;
  for (const name of names) {
    if (!LOG_FILE_RE.test(name)) continue;
    const file = path.join(dir, name);
    let st;
    try {
      st = await fs.lstat(file);
    } catch {
      continue;
    }
    if (st === null || !st.isFile) continue;
    if (clock.wallMs() - Number(st.mtimeNs / 1000000n) <= LOG_KEEP_MS) continue;
    try {
      await fs.unlink(file);
      deleted += 1;
    } catch {
    }
  }
  return deleted;
}
var nullVizLog = Object.freeze({
  write(code, params) {
    lineOf(0, code, params);
  },
  security() {
  },
  error(code) {
    checkCode(code);
  },
  flush: async () => {
  }
});

// src/viz/server/api.ts
var WORLD_MS = 2500;
var STATE = /* @__PURE__ */ new WeakMap();
function internals(api) {
  const st = STATE.get(api);
  if (st === void 0) throw new TypeError("pollSinkFor: the api was not made by createWorldApi");
  return st;
}
function storeOf(st, roomId2) {
  for (const s of st.stores) {
    let id = st.ids.get(s);
    if (id === void 0 && st.ready.has(s)) {
      id = s.snapshot().spec.id;
      st.ids.set(s, id);
    }
    if (id === roomId2) return s;
  }
  return null;
}
function resetAll(st) {
  st.cache = null;
  st.hub.publish({ type: "reset" });
}
function pageStrings() {
  const templates = {};
  for (const code of [...PAGE_CODES].sort()) {
    const e = EN_VIZ[code];
    if (e !== void 0) templates[code] = structuredClone(e);
  }
  return { lang: "en", templates };
}
function createWorldApi(o) {
  const st = {
    stores: o.stores,
    handles: o.handles,
    hub: o.hub,
    clock: o.clock,
    demo: o.demo,
    ready: /* @__PURE__ */ new Set(),
    ids: /* @__PURE__ */ new Map(),
    cache: null,
    collide: /* @__PURE__ */ new Map()
  };
  for (const s of o.stores) void s.ready.then(() => {
    st.ready.add(s);
  }, () => {
  });
  const strings = pageStrings();
  const allReady = () => Promise.all(o.stores.map((s) => s.ready)).then(() => void 0);
  const compute = async (entry) => {
    await allReady();
    const models = o.stores.map((s) => s.snapshot());
    o.stores.forEach((s, i) => st.ids.set(s, models[i].spec.id));
    entry.at = o.clock.monoMs();
    for (; ; ) {
      const world = projectWorld(models, o.hub.seq(), o.demo, o.captions, o.clock.monoMs(), o.handles);
      if (!o.handles.takeCollision()) {
        for (const m of models) st.collide.set(m.spec.id, tagCollisions(m.peers, m.looks));
        entry.cursor = world.cursor;
        return world;
      }
      o.hub.publish({ type: "reset" });
    }
  };
  const fresh = (cursor) => cursor >= o.hub.lastReset() && o.hub.covers(cursor);
  const api = {
    world() {
      const c = st.cache;
      if (c !== null && (c.at === null || c.cursor === null || o.clock.monoMs() - c.at < WORLD_MS && fresh(c.cursor))) return c.world;
      const pending = { at: null, cursor: null };
      const entry = Object.assign(pending, { world: compute(pending) });
      st.cache = entry;
      entry.world.catch(() => {
        if (st.cache === entry) st.cache = null;
      });
      return entry.world;
    },
    async page(roomId2, from, to) {
      await allReady();
      const store = storeOf(st, roomId2);
      if (store === null) return null;
      const m = await store.page(from, to);
      if (m === null) return null;
      let p = projectPage(m, o.clock.monoMs(), o.handles);
      if (o.handles.takeCollision()) {
        resetAll(st);
        p = projectPage(m, o.clock.monoMs(), o.handles);
      }
      if (p.layout !== null) o.hub.publish({ type: "layout", room_id: p.room_id, layout: p.layout });
      return p;
    },
    strings(lang) {
      return LANGS.includes(lang) ? strings : null;
    }
  };
  STATE.set(api, st);
  return api;
}
function pollSinkFor(api, hub, handles, clock, log = nullVizLog) {
  const st = internals(api);
  const logged = (fn) => (...args) => {
    try {
      fn(...args);
    } catch (e) {
      try {
        log.error("UI_INTERNAL_ERROR", e);
      } catch {
      }
      throw e;
    }
  };
  const withRoom = (d, payloads) => {
    const store = storeOf(st, d.roomId);
    if (store === null) return payloads;
    const m = store.snapshot();
    const collide = tagCollisions(m.peers, m.looks);
    const prev = st.collide.get(d.roomId);
    st.collide.set(d.roomId, collide);
    const only = new Set(d.peers.keys());
    if (prev !== void 0) {
      for (const p of collide) if (!prev.has(p)) only.add(p);
      for (const p of prev) if (!collide.has(p)) only.add(p);
    }
    const characters = projectCharacters({ peers: m.peers, looks: m.looks, scene: m.scene, at: m.scene.at }, only, handles);
    return payloads.map((p) => p.type === "timeline" || p.type === "room_snapshot" ? { ...p, characters } : p);
  };
  const publishAll = (payloads) => {
    if (handles.takeCollision()) {
      resetAll(st);
      return;
    }
    for (const p of payloads) hub.publish(p);
  };
  return {
    delta: logged((d) => {
      publishAll(withRoom(d, projectDelta(d, clock.monoMs(), handles)));
    }),
    overlay: logged((roomId2, ov) => {
      if (st.demo) return;
      const overlay = projectOverlay(ov, handles);
      if (overlay !== null) publishAll([{ type: "overlay", room_id: roomId2, overlay }]);
    }),
    roomChanged: logged((roomId2) => {
      const store = storeOf(st, roomId2);
      if (store === null) return;
      const r = projectRoomHeader(store.snapshot());
      publishAll([{ type: "room", room_id: r.room_id, change: "state", label: r.label, branch: r.branch, gone: r.gone, badges: r.badges, unknown: r.unknown }]);
    }),
    reset: logged(() => {
      resetAll(st);
    })
  };
}

// src/viz/server/http.ts
import http from "node:http";

// src/viz/server/shell.ts
var SHELL_HTML = '<!doctype html><html><head><meta charset="utf-8"><title></title><link rel="stylesheet" href="/app.css"><script src="/app.js" defer></script></head><body><main id="app"></main></body></html>';
function staticRoute(path2, a) {
  switch (path2) {
    case "/":
      return { type: "text/html; charset=utf-8", body: SHELL_HTML };
    case "/app.js":
      return { type: "text/javascript; charset=utf-8", body: a.appJs };
    case "/app.css":
      return { type: "text/css; charset=utf-8", body: a.appCss };
    case "/favicon.ico":
      return "favicon";
    default:
      return null;
  }
}

// src/viz/server/http.ts
var CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "font-src 'none'",
  "media-src 'none'",
  "worker-src 'none'",
  "manifest-src 'none'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
  "require-trusted-types-for 'script'",
  "trusted-types 'none'"
].join("; ");
var SECURITY_HEADERS = Object.freeze({
  "Content-Security-Policy": CSP,
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Origin-Agent-Cluster": "?1",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), usb=(), serial=(), hid=(), clipboard-read=(), payment=()",
  "X-DNS-Prefetch-Control": "off",
  "Cache-Control": "no-store"
});
var HTTP_LIMITS = Object.freeze({
  maxHeaderSize: 8192,
  maxUrl: 2048,
  headersTimeout: 5e3,
  requestTimeout: 1e4,
  keepAliveTimeout: 5e3,
  connectionsCheckingInterval: 1e3,
  maxConnections: 32,
  maxSessionBody: 256
});
var REAP_MS = 1e3;
var SSE_RECHECK_MS = 1e3;
function cappedSink(res, clock, log) {
  let ended = false;
  let checkQueued = false;
  let overOnce = false;
  let recheck = null;
  const clearOver = () => {
    overOnce = false;
    recheck?.cancel();
    recheck = null;
  };
  const measure = () => {
    if (ended) return;
    if (res.writableLength <= SSE_BUFFER_MAX) {
      clearOver();
      return;
    }
    if (!overOnce) {
      overOnce = true;
      recheck = clockTimer(clock, SSE_RECHECK_MS, () => {
        recheck = null;
        measure();
      });
      return;
    }
    clearOver();
    ended = true;
    log.security("SEC_VIZ_LIMIT");
    res.destroy();
  };
  const check2 = () => {
    checkQueued = false;
    measure();
  };
  res.on("drain", clearOver);
  res.once("close", () => {
    ended = true;
    clearOver();
  });
  return {
    write: (chunk) => {
      if (ended) return false;
      const ok = res.write(chunk);
      if (!checkQueued) {
        checkQueued = true;
        setImmediate(check2);
      }
      return ok;
    },
    end: () => {
      if (ended) return;
      ended = true;
      res.end();
    },
    onClose: (cb) => {
      res.once("close", cb);
    }
  };
}
var JSON_TYPE = "application/json; charset=utf-8";
var TEXT_TYPE = "text/plain; charset=utf-8";
var SSE_TYPE = "text/event-stream; charset=utf-8";
var SESSION_PATH = "/api/v1/session";
var TIMELINE_RE = /^\/api\/v1\/rooms\/(r[0-9A-HJKMNP-TV-Z]{8})\/timeline$/;
var HEIGHT_RE = /^(0|[1-9][0-9]{0,9})$/;
var LOOPBACK_RE = /^(::ffff:)?127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/;
function rawResponse(status, reason) {
  const lines = [`HTTP/1.1 ${status} ${reason}`];
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) lines.push(`${k}: ${v}`);
  lines.push(`Content-Type: ${TEXT_TYPE}`, "Content-Length: 0", "Connection: close", "", "");
  return lines.join("\r\n");
}
var RAW_400 = rawResponse(400, "Bad Request");
var RAW_408 = rawResponse(408, "Request Timeout");
var RAW_431 = rawResponse(431, "Request Header Fields Too Large");
function headerValues(req, name) {
  const out = [];
  for (let i = 0; i + 1 < req.rawHeaders.length; i += 2) {
    if (req.rawHeaders[i].toLowerCase() === name) out.push(req.rawHeaders[i + 1]);
  }
  return out;
}
function single(req, name) {
  const v = headerValues(req, name);
  return v.length === 1 ? v[0] : void 0;
}
function queryParams(query, keys) {
  if (query === null) return null;
  const out = /* @__PURE__ */ new Map();
  for (const part of query.split("&")) {
    const eq = part.indexOf("=");
    if (eq < 0) return null;
    const k = part.slice(0, eq);
    if (!keys.includes(k) || out.has(k)) return null;
    out.set(k, part.slice(eq + 1));
  }
  return out.size === keys.length ? out : null;
}
var refusal = (status, code, sec, close = true) => ({ status, code, sec, close });
async function createServer(deps) {
  const { clock, log, hub, tokens, api } = deps;
  const server = http.createServer({
    requireHostHeader: false,
    insecureHTTPParser: false,
    maxHeaderSize: HTTP_LIMITS.maxHeaderSize,
    headersTimeout: HTTP_LIMITS.headersTimeout,
    requestTimeout: HTTP_LIMITS.requestTimeout,
    keepAliveTimeout: HTTP_LIMITS.keepAliveTimeout,
    connectionsCheckingInterval: HTTP_LIMITS.connectionsCheckingInterval
  });
  server.headersTimeout = HTTP_LIMITS.headersTimeout;
  server.requestTimeout = HTTP_LIMITS.requestTimeout;
  server.keepAliveTimeout = HTTP_LIMITS.keepAliveTimeout;
  server.maxConnections = HTTP_LIMITS.maxConnections;
  let host = "";
  let origin = "";
  const inFlight = /* @__PURE__ */ new WeakMap();
  const waitingForBody = /* @__PURE__ */ new WeakMap();
  const reaps = /* @__PURE__ */ new Set();
  const reap = (socket) => {
    socket.resume();
    const t = clockTimer(clock, REAP_MS, () => {
      reaps.delete(t);
      socket.destroy();
    });
    reaps.add(t);
    socket.once("close", () => {
      t.cancel();
      reaps.delete(t);
    });
  };
  const send = (res, status, type, body, close) => {
    const buf = Buffer.from(body, "utf8");
    const length = status === 204 ? {} : { "Content-Length": String(buf.length) };
    res.writeHead(status, { ...SECURITY_HEADERS, "Content-Type": type, ...length, ...close ? { Connection: "close" } : {} });
    res.end(status === 204 ? void 0 : buf);
  };
  const sendJson = (res, status, value, close = false) => send(res, status, JSON_TYPE, escapeJson(value), close);
  const refuse4 = (res, r) => {
    if (r.sec !== null) log.security(r.sec);
    if (r.code === null) send(res, r.status, TEXT_TYPE, "", r.close);
    else sendJson(res, r.status, { code: r.code }, r.close);
  };
  const admit2 = (req, path2) => {
    const hosts = headerValues(req, "host");
    if (hosts.length !== 1 || hosts[0] !== host) return refusal(421, "UI_VIZ_BAD_HOST", "SEC_VIZ_BAD_HOST");
    const isApi = path2.startsWith("/api/");
    const isSessionPost = req.method === "POST" && path2 === SESSION_PATH;
    const origins = headerValues(req, "origin");
    if (origins.length > 1 || origins.length === 1 && origins[0] !== origin || isSessionPost && origins.length === 0) {
      return refusal(403, null, "SEC_VIZ_BAD_ORIGIN");
    }
    const sites = headerValues(req, "sec-fetch-site");
    if (sites.length > 1) return refusal(403, null, "SEC_VIZ_BAD_ORIGIN");
    const site = sites[0];
    if (site !== void 0 && site !== "same-origin" && (isApi || site !== "none")) return refusal(403, null, "SEC_VIZ_BAD_ORIGIN");
    const methodOk = req.method === "GET" || req.method === "HEAD" || isSessionPost;
    if (!methodOk) return refusal(405, null, "SEC_VIZ_METHOD");
    const url = req.url ?? "";
    if (url.length > HTTP_LIMITS.maxUrl || !url.startsWith("/")) return refusal(400, null, "SEC_VIZ_LIMIT");
    const te = req.headers["transfer-encoding"];
    const cl = req.headers["content-length"];
    if (isSessionPost) {
      if (cl !== void 0 && Number(cl) > HTTP_LIMITS.maxSessionBody) return refusal(413, null, "SEC_VIZ_LIMIT");
    } else if (te !== void 0 || cl !== void 0 && cl !== "0") {
      return refusal(400, null, "SEC_VIZ_LIMIT");
    }
    if (!LOOPBACK_RE.test(req.socket.remoteAddress ?? "")) return "destroy";
    return null;
  };
  const readBody = (req) => new Promise((resolve) => {
    let size2 = 0;
    const done = (r) => {
      req.removeAllListeners("data");
      resolve(r);
    };
    req.on("data", (chunk) => {
      size2 += chunk.length;
      if (size2 > HTTP_LIMITS.maxSessionBody) done("too_large");
    });
    req.once("end", () => done("ok"));
    req.once("error", () => done("aborted"));
    req.once("close", () => done("aborted"));
  });
  const redeem = async (req, res) => {
    const socket = req.socket;
    waitingForBody.set(socket, res);
    const body = await readBody(req);
    if (waitingForBody.get(socket) === res) waitingForBody.delete(socket);
    if (body === "aborted" || res.headersSent) return;
    if (body === "too_large") return refuse4(res, refusal(413, null, "SEC_VIZ_LIMIT"));
    const r = tokens.redeem(single(req, "x-cowork-launch"));
    if (r.ok) {
      deps.onActivity();
      return sendJson(res, 200, { session: r.session, instance: r.instance });
    }
    if (r.why === "expired") return refuse4(res, refusal(401, "UI_VIZ_LINK_EXPIRED", "SEC_VIZ_LAUNCH_EXPIRED", false));
    if (r.why !== "reused") return refuse4(res, refusal(401, "UI_VIZ_NEED_LINK", "SEC_VIZ_BAD_TOKEN", false));
    let told = false;
    const tell = () => {
      if (told) return;
      told = true;
      deps.onLaunchReused();
    };
    res.once("finish", tell);
    res.once("close", tell);
    sendJson(res, 401, { code: "UI_VIZ_LINK_REUSED" }, true);
    hub.close();
    log.security("SEC_VIZ_LAUNCH_REUSED");
  };
  const stream = (req, res) => {
    res.writeHead(200, { ...SECURITY_HEADERS, "Content-Type": SSE_TYPE });
    res.flushHeaders();
    hub.attach(cappedSink(res, clock, log), single(req, "last-event-id"));
  };
  const notFound = (res) => sendJson(res, 404, { code: "UI_VIZ_NOT_FOUND" });
  const apiRow = (method, path2) => {
    if (method !== "GET") return null;
    if (path2 === "/api/v1/world") return { kind: "world" };
    if (path2 === "/api/v1/stream") return { kind: "stream" };
    if (path2 === "/api/v1/strings") return { kind: "strings" };
    const m = TIMELINE_RE.exec(path2);
    return m === null ? null : { kind: "timeline", room: m[1] };
  };
  const routeApi = async (req, res, row, query) => {
    if (!tokens.checkSession(single(req, "x-cowork-session"))) return refuse4(res, refusal(401, "UI_VIZ_NEED_LINK", "SEC_VIZ_BAD_TOKEN", false));
    deps.onActivity();
    switch (row.kind) {
      case "world":
        return query === null ? sendJson(res, 200, await api.world()) : notFound(res);
      case "stream":
        return query === null ? stream(req, res) : notFound(res);
      case "strings": {
        const q = queryParams(query, ["lang"]);
        if (q === null) return refuse4(res, refusal(400, null, null, false));
        const lang = q.get("lang");
        const strings = LANGS.includes(lang) ? api.strings(lang) : null;
        return strings === null ? notFound(res) : sendJson(res, 200, strings);
      }
      case "timeline": {
        const q = queryParams(query, ["from", "to"]);
        const from = q?.get("from");
        const to = q?.get("to");
        if (from === void 0 || to === void 0 || !HEIGHT_RE.test(from) || !HEIGHT_RE.test(to)) return refuse4(res, refusal(400, null, null, false));
        const page = await api.page(row.room, Number(from), Number(to));
        return page === null ? notFound(res) : sendJson(res, 200, page);
      }
    }
  };
  const route = async (req, res, path2, query) => {
    if (path2 === SESSION_PATH) return req.method === "POST" ? redeem(req, res) : notFound(res);
    if (path2.startsWith("/api/")) {
      const row = apiRow(req.method, path2);
      return row === null ? notFound(res) : routeApi(req, res, row, query);
    }
    const s = query === null ? staticRoute(path2, deps.assets) : null;
    if (s === null) return notFound(res);
    if (s === "favicon") return send(res, 204, TEXT_TYPE, "", false);
    return send(res, 200, s.type, s.body, false);
  };
  const handle = async (req, res, phase) => {
    res.sendDate = false;
    const socket = req.socket;
    inFlight.set(socket, res);
    res.once("close", () => {
      if (inFlight.get(socket) === res) inFlight.delete(socket);
    });
    try {
      if (req.headers.upgrade !== void 0) {
        log.security("SEC_VIZ_METHOD");
        req.socket.destroy();
        return;
      }
      const target = req.url ?? "";
      const q = target.indexOf("?");
      const path2 = q < 0 ? target : target.slice(0, q);
      const query = q < 0 ? null : target.slice(q + 1);
      const verdict = admit2(req, path2);
      if (verdict === "destroy") {
        req.socket.destroy();
        return;
      }
      if (verdict !== null) return refuse4(res, verdict);
      if (phase === "expectation") return send(res, 417, TEXT_TYPE, "", true);
      if (phase === "continue") res.writeContinue();
      await route(req, res, path2, query);
    } catch (err) {
      log.error("UI_INTERNAL_ERROR", err);
      if (res.headersSent) res.destroy();
      else sendJson(res, 500, { code: "UI_INTERNAL_ERROR" }, true);
    }
  };
  server.on("request", (req, res) => {
    void handle(req, res, "request");
  });
  server.on("checkContinue", (req, res) => {
    void handle(req, res, "continue");
  });
  server.on("checkExpectation", (req, res) => {
    void handle(req, res, "expectation");
  });
  server.on("clientError", (err, socket) => {
    if (err.code === "ECONNRESET" || !socket.writable) {
      socket.destroy();
      return;
    }
    const timeout = err.code === "ERR_HTTP_REQUEST_TIMEOUT";
    const waiting = waitingForBody.get(socket);
    if (timeout && waiting !== void 0 && !waiting.headersSent) {
      log.security("SEC_VIZ_LIMIT");
      send(waiting, 408, TEXT_TYPE, "", true);
      reap(socket);
      return;
    }
    if (inFlight.has(socket)) {
      socket.destroy();
      return;
    }
    if (!(timeout && socket.bytesRead === 0)) log.security("SEC_VIZ_LIMIT");
    socket.end(err.code === "HPE_HEADER_OVERFLOW" ? RAW_431 : timeout ? RAW_408 : RAW_400);
    reap(socket);
  });
  const destroy = (_req, socket) => {
    log.security("SEC_VIZ_METHOD");
    socket.destroy();
  };
  server.on("upgrade", destroy);
  server.on("connect", destroy);
  const closeServer = () => new Promise((resolve) => {
    server.close(() => resolve());
    server.closeAllConnections();
  });
  const bound = await new Promise((resolve) => {
    server.once("error", () => resolve(false));
    server.listen({ host: "127.0.0.1", port: 0, exclusive: true }, () => resolve(true));
  });
  const a = bound ? server.address() : null;
  if (a === null || typeof a === "string" || a.address !== "127.0.0.1" || a.family !== "IPv4") {
    await closeServer();
    return { refuse: "RF_VIZ_BIND_FAILED" };
  }
  server.on("error", (err) => log.error("UI_INTERNAL_ERROR", err));
  const port = a.port;
  host = `127.0.0.1:${port}`;
  origin = `http://127.0.0.1:${port}`;
  let commentTimer;
  const comment = () => {
    hub.comment();
    commentTimer = clockTimer(clock, COMMENT_MS, comment);
  };
  commentTimer = clockTimer(clock, COMMENT_MS, comment);
  let closing = null;
  return {
    port,
    close: () => {
      if (closing === null) {
        commentTimer.cancel();
        for (const t of reaps) t.cancel();
        reaps.clear();
        closing = closeServer();
      }
      return closing;
    }
  };
}

// src/viz/server/poll.ts
var POLL_MS = 2500;
function startPoll(stores, sink, clock) {
  let stopped = false;
  let timer = null;
  let running = Promise.resolve();
  const ids = /* @__PURE__ */ new Map();
  const idOf = (s) => {
    let id = ids.get(s);
    if (id === void 0) {
      id = s.snapshot().spec.id;
      ids.set(s, id);
    }
    return id;
  };
  const report = (s, r) => {
    let failed = false;
    const call = (fn) => {
      try {
        fn();
        return true;
      } catch {
        failed = true;
        return false;
      }
    };
    const { overlay, delta, change } = r;
    if (overlay !== null) call(() => sink.overlay(idOf(s), overlay));
    if (delta !== null) call(() => sink.delta(delta));
    let reset = false;
    if (change === "rebuilt") reset = call(() => sink.reset());
    else if (change === "state") call(() => sink.roomChanged(idOf(s)));
    if (failed && !reset) call(() => sink.reset());
  };
  const pass = async () => {
    for (const s of stores) {
      if (stopped) return;
      let r;
      try {
        r = await s.tick();
      } catch {
        continue;
      }
      report(s, r);
    }
  };
  const arm = (ms) => {
    if (stopped) return;
    timer = clockTimer(clock, ms, () => {
      timer = null;
      const started = clock.monoMs();
      running = pass().then(() => arm(Math.max(0, started + POLL_MS - clock.monoMs())));
    });
  };
  arm(POLL_MS);
  return async () => {
    stopped = true;
    timer?.cancel();
    timer = null;
    await running;
  };
}

// src/git/oid.ts
var OidError = class extends Error {
  constructor(message) {
    super(message);
    this.name = "OidError";
  }
};
var OID_RE = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
function parseOid(s) {
  const t = typeof s === "string" && s.endsWith("\n") ? s.slice(0, -1) : s;
  if (typeof t !== "string" || !OID_RE.test(t)) {
    const shown = typeof t === "string" ? JSON.stringify(t.length > 80 ? `${t.slice(0, 80)}...` : t) : typeof t;
    throw new OidError(`not an object id: ${shown}`);
  }
  return t;
}
function isOid(x) {
  return typeof x === "string" && OID_RE.test(x);
}

// src/board/boardCommit.ts
import { deflateSync, inflateSync } from "node:zlib";

// src/git/trailers.ts
var SKIP_SUBJECT_PREFIX = "[skip ci] ***NO_CI***";
var TRAILER_LINE = /^([A-Za-z][A-Za-z0-9-]*):(?: (.*))?$/;
function parseMessage(raw) {
  const lines = raw.split("\n");
  while (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  const subject = lines[0] ?? "";
  let start = lines.length;
  while (start > 0 && lines[start - 1] !== "") start--;
  const trailers = [];
  if (start > 0) {
    for (const line of lines.slice(start)) {
      const m = TRAILER_LINE.exec(line);
      if (m !== null) trailers.push({ key: m[1], value: m[2] ?? "" });
    }
  }
  return { subject, trailers };
}

// src/git/repo.ts
var GitCommandError = class extends Error {
  argv;
  code;
  stderrText;
  constructor(argv2, code, stderr) {
    const text = stderr.toString("utf8").trim();
    super(`git ${argv2.slice(0, 3).join(" ")} failed with exit code ${code}${text.length > 0 ? `: ${text.slice(0, 300)}` : ""}`);
    this.name = "GitCommandError";
    this.argv = [...argv2];
    this.code = code;
    this.stderrText = text;
  }
};
function headerOid(o, line, prefixLength, hexLength) {
  const hex = line.slice(prefixLength);
  if (hex.length !== hexLength || !/^[0-9a-fA-F]+$/.test(hex)) throw new OidError(`commit ${o}: malformed header line ${JSON.stringify(line.slice(0, 80))}`);
  return parseOid(Buffer.from(hex.toLowerCase(), "latin1").toString("latin1"));
}
function parseCommitObject(o, raw) {
  const split = raw.indexOf("\n\n");
  const header = split < 0 ? raw : raw.slice(0, split);
  const message = split < 0 ? "" : raw.slice(split + 2);
  const lines = header.split("\n");
  const first = lines[0] ?? "";
  if (!first.startsWith("tree ")) throw new Error(`commit ${o} has no tree line`);
  const tree = headerOid(o, first, "tree ".length, o.length);
  const parents = [];
  for (let i = 1; i < lines.length && lines[i].startsWith("parent "); i++) parents.push(headerOid(o, lines[i], "parent ".length, o.length));
  const { subject, trailers } = parseMessage(message);
  return { oid: o, tree, parents, subject, trailers };
}

// src/board/canonicalJson.ts
var MAX_JSON_DEPTH = 64;
function isPlainObject(v) {
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}
function write(v, out, open, depth) {
  if (v === null) {
    out.push("null");
    return;
  }
  switch (typeof v) {
    case "boolean":
      out.push(v ? "true" : "false");
      return;
    case "number":
      if (!Number.isFinite(v)) throw new RangeError(`canonicalJson: non-finite number ${String(v)}`);
      out.push(JSON.stringify(v));
      return;
    case "string":
      out.push(JSON.stringify(v));
      return;
    case "object":
      break;
    default:
      throw new TypeError(`canonicalJson: ${typeof v} is not JSON`);
  }
  const o = v;
  if (depth > MAX_JSON_DEPTH) throw new TypeError(`canonicalJson: nesting deeper than ${MAX_JSON_DEPTH}`);
  if (open.has(o)) throw new TypeError("canonicalJson: cyclic value");
  open.add(o);
  if (Array.isArray(o)) {
    const arr = o;
    out.push("[");
    for (let i = 0; i < arr.length; i++) {
      if (!(i in arr)) throw new TypeError(`canonicalJson: sparse array hole at index ${i}`);
      if (i > 0) out.push(",");
      write(arr[i], out, open, depth + 1);
    }
    out.push("]");
  } else {
    if (!isPlainObject(o)) throw new TypeError(`canonicalJson: ${o.constructor?.name ?? "object"} is not a plain object`);
    const rec = o;
    const keys = Object.keys(rec).filter((k) => rec[k] !== void 0).sort();
    out.push("{");
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (i > 0) out.push(",");
      out.push(JSON.stringify(k), ":");
      write(rec[k], out, open, depth + 1);
    }
    out.push("}");
  }
  open.delete(o);
}
function canonicalJson(v) {
  const out = [];
  write(v, out, /* @__PURE__ */ new Set(), 1);
  return out.join("");
}
function canonicalBytes(v) {
  return Buffer.from(canonicalJson(v), "utf8");
}

// src/board/ops.ts
var OP_TYPES = /* @__PURE__ */ new Set([
  "join",
  "leave",
  "caps",
  "seat_start",
  "seat_end",
  "claim",
  "release",
  "request",
  "request_status",
  "answer",
  "note",
  "presume_absent",
  "hold",
  "event",
  "save"
]);
var PLAN2_FOLDED_TYPES = /* @__PURE__ */ new Set(["join", "leave", "caps", "seat_start", "seat_end", "event", "save", "hold", "claim", "release"]);
var HOLD_OP_KINDS = /* @__PURE__ */ new Set(["PATCH", "PIN", "INCOMING"]);
var HOLD_OP_STATES = /* @__PURE__ */ new Set(["ACTIVE", "CONFLICTED", "PARKED", "SUBSUMED", "GONE", "RESOLVED_PUBLISH", "RESOLVED_DISCARD"]);
var HOLD_OP_OFFERS = /* @__PURE__ */ new Set(["none", "pending_leftover", "offered", "accepted", "returned"]);
var HOLD_OP_RESIDENCES = /* @__PURE__ */ new Set(["ON_DISK", "OFF_DISK"]);
var OPS_MAX_LINES = 1e3;
var OPS_MAX_BYTES = 65536;
var OP_MAX_LINE_BYTES = 16384;
var REASON_CODE_RE = /^[A-Z][A-Z0-9_]{2,47}$/;
var EVENT_KINDS2 = /* @__PURE__ */ new Set(["K1", "K2", "K3", "K4", "K5", "K6", "K7", "breach", "freeze", "unfreeze", "incident", "nonretryable", "health"]);
var CID_RE = /^[0-9A-HJKMNP-TV-Z]{8}$/;
function isObj(v) {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}
var isStr = (v) => typeof v === "string";
var isBool = (v) => typeof v === "boolean";
var isStrArray = (v) => Array.isArray(v) && v.every(isStr);
function fingerprint(v) {
  if (!isObj(v) || !isObj(v["filters"])) return null;
  const filters = v["filters"];
  if (!Object.values(filters).every(isStr)) return null;
  const { autocrlf, eol_attrs: eolAttrs, git } = v;
  if (!isStr(autocrlf) || !isStr(eolAttrs) || !isStr(git)) return null;
  return { filters: Object.fromEntries(Object.entries(filters)), autocrlf, eol_attrs: eolAttrs, git };
}
function typed(id, type, v) {
  switch (type) {
    case "join": {
      const { display, plugin_version: pv, plugin_sha: ps, proto, regionSpec, coauthor_optin: co } = v;
      const cf = fingerprint(v["config_fingerprint"]);
      if (!isStr(display) || !isStr(pv) || !isStr(ps) || !isStr(regionSpec) || cf === null) return null;
      if (typeof proto !== "number" || !Number.isSafeInteger(proto) || proto < 0) return null;
      if (co !== false && !isStr(co)) return null;
      return { id, type, display, plugin_version: pv, plugin_sha: ps, proto, regionSpec, config_fingerprint: cf, coauthor_optin: co };
    }
    case "leave":
      return { id, type };
    case "caps": {
      const { custom_refs: cr, lease, delete: del, push_options: po, two_parent_ok: tp } = v;
      if (!isBool(cr) || !isBool(lease) || !isBool(del) || !isBool(po) || !isBool(tp)) return null;
      return { id, type, custom_refs: cr, lease, delete: del, push_options: po, two_parent_ok: tp };
    }
    case "seat_start":
    case "seat_end": {
      const { seat_id: seat, permission_mode: mode } = v;
      if (!isStr(seat) || !validId("hex128", seat) || !isStr(mode)) return null;
      return { id, type, seat_id: seat, permission_mode: mode };
    }
    case "event": {
      const { cid, kind, refs, reason_code: rc } = v;
      if (!isStr(cid) || !CID_RE.test(cid) || !isStr(kind) || !EVENT_KINDS2.has(kind) || !isStrArray(refs)) return null;
      if (!isStr(rc) || !REASON_CODE_RE.test(rc)) return null;
      return { id, type, cid, kind, refs: [...refs], reason_code: rc };
    }
    case "save": {
      const { save_commit: sc, saved_live: sl, chain_base: cb, released_claim_ids: rel } = v;
      if (!isOid(sc) || !isOid(sl) || !isOid(cb) || !isStrArray(rel)) return null;
      return { id, type, save_commit: sc, saved_live: sl, chain_base: cb, released_claim_ids: [...rel] };
    }
    case "hold":
      return holdOp(id, v);
    case "claim":
      return claimOp(id, v);
    case "release":
      return releaseOp(id, v);
    default:
      return opaque(type, v);
  }
}
var CLAIM_RELEASE_REASONS = /* @__PURE__ */ new Set(["explicit", "answer", "save", "seat_end", "stop", "reservation_transfer"]);
var RELEASE_REASONS = CLAIM_RELEASE_REASONS;
function isAbsentPathForm(op) {
  return op.base_blob === null && op.ranges.length === 0 && op.tombstones.length > 0;
}
function claimOp(id, v) {
  const { claim_id: claimId, path: path2, anchor, base_blob: base, ranges, tombstones: tombs, granularity, label, regionSpec, cs_id: csId, holder, reserved_for_req: res } = v;
  if (!isStr(claimId) || !validId("claim", claimId)) return null;
  if (!isStr(path2) || !validPathSyntax(path2)) return null;
  if (!isStr(anchor) || !isOid(anchor)) return null;
  const isRange = (r) => Array.isArray(r) && r.length === 2 && isInt(r[0], 1) && isInt(r[1], 1) && r[0] <= r[1];
  const sortedDisjoint = (rs2) => {
    for (let i = 1; i < rs2.length; i++) if (!(rs2[i - 1][1] < rs2[i][0])) return false;
    return true;
  };
  if (!Array.isArray(ranges) || !ranges.every(isRange) || !sortedDisjoint(ranges)) return null;
  const rs = ranges.map((r) => [r[0], r[1]]);
  if (!Array.isArray(tombs)) return null;
  const ts = [];
  for (const t of tombs) {
    if (!isObj(t)) return null;
    const { anchor: ta, ranges: tr } = t;
    if (!isStr(ta) || !isOid(ta) || !Array.isArray(tr) || !tr.every(isRange) || !sortedDisjoint(tr)) return null;
    ts.push({ anchor: ta, ranges: tr.map((r) => [r[0], r[1]]) });
  }
  const baseOk = base === null ? rs.length === 0 && ts.length > 0 : isOid(base);
  if (!baseOk) return null;
  if (granularity !== "symbol" && granularity !== "block" && granularity !== "file") return null;
  if (!isObj(label)) return null;
  const { kind, qualname, simple, type: lt, disc } = label;
  if (!isStr(kind) || !isStr(qualname) || !isStr(simple) || !isStr(lt) || !isStr(disc)) return null;
  if (!isStr(regionSpec)) return null;
  if (!isStr(csId) || !validId("cs", csId)) return null;
  if (!isObj(holder)) return null;
  const { peer, seat, agent } = holder;
  if (!isStr(peer) || !validId("hex128", peer) || !isStr(seat) || !validId("hex128", seat) || !isStr(agent) || agent.length === 0 || agent.length > 64) return null;
  if (res !== void 0 && !(isStr(res) && validId("ulid", res))) return null;
  const op = {
    id,
    type: "claim",
    claim_id: claimId,
    path: path2,
    anchor,
    base_blob: base,
    ranges: rs,
    tombstones: ts,
    granularity,
    label: { kind, qualname, simple, type: lt, disc },
    regionSpec,
    cs_id: csId,
    holder: { peer, seat, agent }
  };
  if (res !== void 0) op.reserved_for_req = res;
  return op;
}
function releaseOp(id, v) {
  const { claim_ids: ids, reason } = v;
  if (!isStrArray(ids) || !ids.every((s) => validId("claim", s))) return null;
  if (!isStr(reason) || !RELEASE_REASONS.has(reason)) return null;
  return { id, type: "release", claim_ids: [...ids], reason };
}
var MAX_TEXT = 256;
var GUARD_CLASSES = /* @__PURE__ */ new Set(["PREDICATE", "DECISION"]);
var PATHLESS_GUARD = "host-reject";
var isInt = (x, min) => typeof x === "number" && Number.isSafeInteger(x) && x >= min;
function isText(v) {
  if (typeof v !== "string" || v.length === 0 || v.length > MAX_TEXT) return false;
  for (let i = 0; i < v.length; i++) {
    const c = v.charCodeAt(i);
    if (c < 32 || c === 127) return false;
  }
  return true;
}
var guardNamePart = (name) => {
  const colon = name.indexOf(":");
  return colon < 0 ? name : name.slice(0, colon);
};
function parseHoldFields(v) {
  const { rev, kind, residence, state, offer, guards, paths, origin, cs_ids: csIds, peer_authors: authors, local_only: localOnly } = v;
  if (!isInt(rev, 1)) return null;
  if (!isStr(kind) || !HOLD_OP_KINDS.has(kind)) return null;
  if (residence !== null && !(isStr(residence) && HOLD_OP_RESIDENCES.has(residence))) return null;
  if (!isStr(state) || !HOLD_OP_STATES.has(state) || !isStr(offer) || !HOLD_OP_OFFERS.has(offer)) return null;
  if (!Array.isArray(guards)) return null;
  const gs = [];
  for (const g of guards) {
    if (!isObj(g)) return null;
    const { name, class: cls, owner } = g;
    if (!isText(name) || !isStr(cls) || !GUARD_CLASSES.has(cls) || !isText(owner)) return null;
    gs.push({ name, class: cls, owner });
  }
  if (!isStrArray(paths) || !paths.every(validPathSyntax)) return null;
  for (let i = 1; i < paths.length; i++) {
    if (!(paths[i - 1] < paths[i])) return null;
  }
  if (paths.length === 0 && !(kind === "PIN" && gs.some((g) => guardNamePart(g.name) === PATHLESS_GUARD))) return null;
  if (!isText(origin)) return null;
  if (!isStrArray(csIds) || !csIds.every((s) => validId("cs", s))) return null;
  if (!isStrArray(authors) || !authors.every((s) => validId("hex128", s))) return null;
  if (!isBool(localOnly)) return null;
  return {
    rev,
    kind,
    residence,
    state,
    offer,
    guards: gs,
    paths: [...paths],
    origin,
    cs_ids: [...csIds],
    peer_authors: [...authors],
    local_only: localOnly
  };
}
function holdOp(id, v) {
  const { hold_id: holdId, prev_rev: prevRev } = v;
  if (!isStr(holdId) || !validId("ulid", holdId)) return null;
  const f = parseHoldFields(v);
  if (f === null) return null;
  const prev = prevRev === null ? null : isInt(prevRev, 1) && prevRev < f.rev ? prevRev : void 0;
  if (prev === void 0) return null;
  return { id, type: "hold", hold_id: holdId, prev_rev: prev, ...f };
}
function opaque(type, v) {
  const required = type === "request" ? "path" : null;
  if (required !== null && !(required in v)) return null;
  if ("path" in v && !(isStr(v["path"]) && validPathSyntax(v["path"]))) return null;
  if ("paths" in v && !(isStrArray(v["paths"]) && v["paths"].every(validPathSyntax))) return null;
  if ("cs_id" in v && !(isStr(v["cs_id"]) && validId("cs", v["cs_id"]))) return null;
  if ("cs_ids" in v && !(isStrArray(v["cs_ids"]) && v["cs_ids"].every((s) => validId("cs", s)))) return null;
  if ("req_id" in v && !(isStr(v["req_id"]) && validId("ulid", v["req_id"]))) return null;
  if ("reason_code" in v && !(isStr(v["reason_code"]) && REASON_CODE_RE.test(v["reason_code"]))) return null;
  return v;
}
function nestedDeeperThan(v, max) {
  const values = [v];
  const depths = [1];
  while (values.length > 0) {
    const x = values.pop();
    const d = depths.pop();
    if (typeof x !== "object" || x === null) continue;
    if (d > max) return true;
    for (const child of Array.isArray(x) ? x : Object.values(x)) {
      if (typeof child === "object" && child !== null) {
        values.push(child);
        depths.push(d + 1);
      }
    }
  }
  return false;
}
function parseOpLine(line) {
  try {
    if (typeof line !== "string" || Buffer.byteLength(line, "utf8") > OP_MAX_LINE_BYTES) return null;
    const v = JSON.parse(line);
    if (nestedDeeperThan(v, MAX_JSON_DEPTH) || !isObj(v)) return null;
    const { id, type } = v;
    if (!isStr(id) || parseOpId(id) === null || !isStr(type) || !OP_TYPES.has(type)) return null;
    const op = typed(id, type, v);
    if (op === null) return null;
    canonicalJson(op);
    return op;
  } catch {
    return null;
  }
}

// src/board/protocol.ts
var PROTO = 1;
var FALLBACK = { budget: 6, G_s: 10, S_s: 3 };
var positive = (v, fallback) => typeof v === "number" && Number.isFinite(v) && v > 0 ? v : fallback;
function readProtocol(buf) {
  let v = null;
  if (buf !== null) {
    try {
      v = JSON.parse(buf.toString("utf8"));
    } catch {
      v = null;
    }
  }
  const o = typeof v === "object" && v !== null && !Array.isArray(v) ? v : {};
  const proto = o["proto"];
  return {
    proto: typeof proto === "number" && Number.isSafeInteger(proto) && proto >= 0 ? proto : 0,
    regionSpec: typeof o["regionSpec"] === "string" ? o["regionSpec"] : "",
    budget: positive(o["budget"], FALLBACK.budget),
    G_s: positive(o["G_s"], FALLBACK.G_s),
    S_s: positive(o["S_s"], FALLBACK.S_s)
  };
}

// src/board/boardCommit.ts
var BOARD_TREE_MAX_BYTES = 5e6;
var BOARD_COMMIT_OBJECT_MAX_BYTES = 1048576;
var BOARD_ROOT_TREE_MAX_BYTES = 4096;
var BATCH_READ_MAX_BYTES = 33554432;
var SKIP_CHECKS = "skip-checks";
var PROTO_KEY = "Cowork-Proto";
var CS_KEY = "Cowork-CS";
var CS_PATHS_KEY = "Cowork-CS-Paths";
var BASE_KEY = "Cowork-Base";
var HELD_DIR = "held";
var CS_PATHS_MAX = 256;
var CS_PATHS_MAX_BYTES = CS_PATHS_MAX * 4096 + CS_PATHS_MAX - 1;
var CS_STATES = /* @__PURE__ */ new Set(["closed", "checkpoint"]);
var CS_ORIGINS = /* @__PURE__ */ new Set(["prompt", "wake", "human"]);
var CS_CHECKS = /* @__PURE__ */ new Set(["pass", "fail", "skipped"]);
var COUNT_RE = /^(?:0|[1-9][0-9]*)$/;
function parseWriter(s) {
  return parseOpId(s);
}
function parseCount(s) {
  if (!COUNT_RE.test(s)) return null;
  const n = Number(s);
  return Number.isSafeInteger(n) ? n : null;
}
function parseCs(value) {
  const t = value.split(" ");
  if (t.length !== 6) return null;
  const field = (i, key) => t[i].startsWith(`${key}=`) ? t[i].slice(key.length + 1) : null;
  const csId = t[0];
  const state = field(1, "state");
  const seq = field(2, "seq");
  const origin = field(3, "origin");
  const checks = field(4, "checks");
  const paths = field(5, "paths");
  if (!validId("cs", csId) || state === null || !CS_STATES.has(state) || origin === null || !CS_ORIGINS.has(origin) || checks === null || !CS_CHECKS.has(checks)) return null;
  const seqN = seq === null ? null : parseCount(seq);
  const pathsN = paths === null ? null : parseCount(paths);
  if (seqN === null || pathsN === null) return null;
  return { csId, state, seq: seqN, origin, checks, paths: pathsN };
}
function decodeCsPaths(s) {
  if (typeof s !== "string" || !/^[A-Za-z0-9_-]+$/.test(s)) return null;
  let raw;
  try {
    raw = inflateSync(Buffer.from(s, "base64url"), { maxOutputLength: CS_PATHS_MAX_BYTES });
  } catch {
    return null;
  }
  const text = raw.toString("utf8");
  if (!Buffer.from(text, "utf8").equals(raw)) return null;
  if (text.length === 0) return [];
  const paths = text.split("\0");
  if (paths.length > CS_PATHS_MAX || !paths.every((p) => validPathSyntax(p)) || new Set(paths).size !== paths.length) return null;
  return paths;
}
function parseCsTrailers(trailers) {
  const cs = [];
  const counts = /* @__PURE__ */ new Map();
  for (const t of trailers) {
    if (t.key !== CS_KEY) continue;
    const c = parseCs(t.value);
    if (c === null || counts.has(c.csId)) continue;
    cs.push(c);
    counts.set(c.csId, c.paths);
  }
  const paths = /* @__PURE__ */ new Map();
  for (const t of trailers) {
    if (t.key !== CS_PATHS_KEY) continue;
    const sp = t.value.indexOf(" ");
    if (sp <= 0) continue;
    const csId = t.value.slice(0, sp);
    const n = counts.get(csId);
    if (n === void 0 || paths.has(csId)) continue;
    const list = decodeCsPaths(t.value.slice(sp + 1));
    if (list !== null && list.length === n) paths.set(csId, list);
  }
  return { cs, paths };
}
var HELD_STAGES = ["h0", "h1", "s1", "s2", "s3"];
var STAGE_SET = new Set(HELD_STAGES);
var NUL2 = String.fromCharCode(0);
var NUL_BYTE = Buffer.from(NUL2, "utf8");
function isAbsentRecord(parts) {
  return parts.length === 2 && parts[0].length > 0 && /^[a-z]+$/.test(parts[1]);
}
function batchObjects(out, expected) {
  const items = [];
  let pos2 = 0;
  while (items.length < expected) {
    const nl = out.indexOf(10, pos2);
    if (nl < 0) throw new Error("cat-file --batch: truncated output");
    const parts = out.toString("utf8", pos2, nl).split(" ");
    pos2 = nl + 1;
    if (isAbsentRecord(parts)) {
      items.push(null);
      continue;
    }
    const size2 = Number(parts[2]);
    if (parts.length !== 3 || !Number.isSafeInteger(size2) || size2 < 0 || pos2 + size2 > out.length) {
      throw new Error(`cat-file --batch: malformed header ${JSON.stringify(parts.join(" ").slice(0, 120))}`);
    }
    items.push({ type: parts[1], body: out.subarray(pos2, pos2 + size2) });
    pos2 += size2 + 1;
  }
  return items;
}
function modeType(mode) {
  const fmt = Number.parseInt(mode.slice(-6), 8) & 61440;
  return fmt === 16384 ? "tree" : fmt === 32768 || fmt === 40960 ? "blob" : "commit";
}
function isTreeMode(mode) {
  return /^[0-7]+$/.test(mode) && modeType(mode) === "tree";
}
function eachTreeEntry(raw, hashBytes, fn) {
  let pos2 = 0;
  while (pos2 < raw.length) {
    const sp = raw.indexOf(32, pos2);
    const nul = sp < 0 ? -1 : raw.indexOf(0, sp + 1);
    if (nul < 0 || nul + 1 + hashBytes > raw.length) throw new Error("readBoardCommit: malformed tree object");
    fn(raw.toString("latin1", pos2, sp), sp + 1, nul, raw.toString("hex", nul + 1, nul + 1 + hashBytes));
    pos2 = nul + 1 + hashBytes;
  }
}
function subtreeNames(raw, hashBytes) {
  const names = [];
  eachTreeEntry(raw, hashBytes, (mode, start, end) => {
    if (isTreeMode(mode)) names.push(raw.toString("utf8", start, end));
  });
  return names;
}
var REPO_PATH_MAX_BYTES = 4096;
var HELD_MAX_TREE_DEPTH = 2 + REPO_PATH_MAX_BYTES / 2 - 1;
var HELD_MAX_TREE_PATH_BYTES = 26 + 1 + 2 + 1 + (REPO_PATH_MAX_BYTES - 2);
var WALK_MAX_TREE_DEPTH = HELD_MAX_TREE_DEPTH + 2;
var HELD_PREFIX_BYTES = HELD_DIR.length + 1;
var maxDistinctTrees = (hashBytes, readMax) => Math.floor(readMax / (hashBytes + 4)) + 1;
var FACTS_CACHE_MAX = 2 * maxDistinctTrees(20, BOARD_TREE_MAX_BYTES);
function batchCheck(out, expected) {
  const lines = out.toString("utf8").split("\n");
  const items = [];
  for (let i = 0; i < expected; i++) {
    const line = lines[i];
    if (line === void 0 || i + 1 >= lines.length) throw new Error("cat-file --batch-check: truncated output");
    const parts = line.split(" ");
    if (isAbsentRecord(parts)) {
      items.push(null);
      continue;
    }
    const size2 = Number(parts[2]);
    if (parts.length !== 3 || !isOid(parts[0]) || !Number.isSafeInteger(size2) || size2 < 0) {
      throw new Error(`cat-file --batch-check: malformed record ${JSON.stringify(line.slice(0, 120))}`);
    }
    items.push({ oid: parts[0], type: parts[1], size: size2 });
  }
  return items;
}
function capViolation(e) {
  const root = e.root?.size ?? 0;
  if (root > BOARD_ROOT_TREE_MAX_BYTES) return { reason: "board_too_large", detail: `a root tree object of ${root} bytes > ${BOARD_ROOT_TREE_MAX_BYTES}` };
  if (e.ops !== null && e.ops.size > OPS_MAX_BYTES) return { reason: "ops_too_large", detail: `an ops.jsonl of ${e.ops.size} bytes > ${OPS_MAX_BYTES}` };
  const files = (e.ops?.size ?? 0) + (e.protocol?.size ?? 0) + (e.checkpoint?.size ?? 0);
  const held = e.held?.size ?? 0;
  if (files > BOARD_TREE_MAX_BYTES || held > BOARD_TREE_MAX_BYTES) {
    return { reason: "board_too_large", detail: `more than the ${BOARD_TREE_MAX_BYTES}-byte board tree cap (files ${files}, held/ ${held})` };
  }
  if (e.checkpoint === null) return { reason: "entry_missing", detail: "no checkpoint/state.json blob (PRO-02)" };
  return null;
}
var UTF8_STRICT = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
function decodeLine(bytes2) {
  try {
    return UTF8_STRICT.decode(bytes2);
  } catch {
    return "";
  }
}
function opsLinesOf(buf) {
  const lines = [];
  if (buf === null) return lines;
  let pos2 = 0;
  while (lines.length < OPS_MAX_LINES && pos2 < buf.length) {
    const lf = buf.indexOf(10, pos2);
    const end = lf < 0 ? buf.length : lf;
    lines.push(decodeLine(buf.subarray(pos2, end)));
    pos2 = end + 1;
  }
  return lines;
}
function hasMarkers(c) {
  return c.subject.startsWith(SKIP_SUBJECT_PREFIX) && c.trailers.some((t) => t.key === SKIP_CHECKS) && c.trailers.some((t) => t.key === PROTO_KEY);
}
function liveShape(c, expectedPrev) {
  if (!hasMarkers(c)) return null;
  const bases = c.trailers.filter((t) => t.key === BASE_KEY).map((t) => t.value);
  if (expectedPrev === null) return c.parents.length === 0 && bases.length === 1 && isOid(bases[0]) ? "genesis" : null;
  if (c.parents[0] !== expectedPrev) return null;
  if (c.parents.length === 1) return bases.length === 0 ? "ordinary" : null;
  if (c.parents.length === 2) return bases.length === 1 && bases[0] === c.parents[1] ? "base_move" : null;
  return null;
}

// src/board/fold.ts
var CHECKPOINT_EVERY = 256;
var COMPACT_AGE = 512;
var K_EVICT = 200;
var CONFLICT_KINDS = /* @__PURE__ */ new Set(["K1", "K2", "K3", "K4", "K5", "K6", "K7", "breach"]);
var EVENT_KINDS3 = /* @__PURE__ */ new Set(["K1", "K2", "K3", "K4", "K5", "K6", "K7", "breach", "freeze", "unfreeze", "incident", "nonretryable", "health"]);
var OP_TYPES2 = /* @__PURE__ */ new Set([
  "join",
  "leave",
  "caps",
  "seat_start",
  "seat_end",
  "claim",
  "release",
  "request",
  "request_status",
  "answer",
  "note",
  "presume_absent",
  "hold",
  "event",
  "save"
]);
var CID_RE2 = /^[0-9A-HJKMNP-TV-Z]{8}$/;
var HOLD_TERMINAL = /* @__PURE__ */ new Set(["SUBSUMED", "GONE", "RESOLVED_PUBLISH", "RESOLVED_DISCARD"]);
var has = (o, k) => Object.hasOwn(o, k);
var isInt2 = (x, min) => typeof x === "number" && Number.isSafeInteger(x) && x >= min;
function peerOf(s, peer) {
  return has(s.peers, peer) ? s.peers[peer] : void 0;
}
function initialFoldState(protocol) {
  return {
    v: 1,
    height: -1,
    proto: isInt2(protocol.proto, 0) ? protocol.proto : 0,
    teamRegionSpec: protocol.regionSpec,
    caps: null,
    peers: {},
    seats: {},
    claims: {},
    requests: {},
    holds: {},
    notes: {},
    events: {},
    last_save: null,
    record_count: 0
  };
}
function validWriter(w) {
  if (w === null || typeof w !== "object") return null;
  return validId("hex128", w.peer) && validId("hex128", w.epoch) && isInt2(w.seq, 1) ? w : null;
}
function genericOk(s, w, id, prevSeq, type) {
  if (id.peer !== w.peer || id.epoch !== w.epoch) return false;
  if (id.seq >= w.seq || id.seq <= prevSeq) return false;
  const rec = peerOf(s, w.peer);
  if (rec !== void 0) {
    if (rec.retired_epochs.includes(w.epoch)) return false;
    if (rec.epoch === w.epoch && id.seq <= rec.last_seq) return false;
  }
  return type === "join" || rec !== void 0 && rec.epoch === w.epoch && rec.status === "active";
}
function endSeats(s, peer, epoch, h) {
  const prefix = `${peer}/${epoch}/`;
  for (const [key, seat] of Object.entries(s.seats)) {
    if (key.startsWith(prefix) && seat.status === "live") s.seats[key] = { status: "ended", permission_mode: seat.permission_mode, ended_height: h };
  }
}
function applyJoin(s, w, op, seq, h, claimsOn) {
  const cf = op.config_fingerprint;
  const fields = {
    display: op.display,
    plugin_version: op.plugin_version,
    plugin_sha: op.plugin_sha,
    regionSpec: op.regionSpec,
    config_fingerprint: { filters: Object.fromEntries(Object.entries(cf.filters)), autocrlf: cf.autocrlf, eol_attrs: cf.eol_attrs, git: cf.git },
    coauthor_optin: op.coauthor_optin
  };
  const rec = peerOf(s, w.peer);
  if (rec === void 0) {
    s.peers[w.peer] = { epoch: w.epoch, status: "active", retired_epochs: [], ...fields, last_seq: seq, last_height: -1 };
    return;
  }
  if (rec.epoch !== w.epoch) {
    if (claimsOn) {
      releaseWhere(s.claims, (c) => c.holder.peer === w.peer && c.holder.epoch === rec.epoch, "superseded", h);
      endGrantsIn(s.claims, { kind: "epoch_end", peer: w.peer, epoch: rec.epoch });
    }
    rec.retired_epochs.push(rec.epoch);
    endSeats(s, w.peer, rec.epoch, h);
    rec.epoch = w.epoch;
    rec.last_seq = seq;
  } else if (claimsOn && rec.status !== "active") {
    releaseWhere(s.claims, (c) => c.state === "STALE" && c.holder.peer === w.peer && c.holder.epoch === w.epoch, void 0, h);
  }
  rec.status = "active";
  Object.assign(rec, fields);
}
function applyOp(s, w, op, seq, h, claimsOn) {
  switch (op.type) {
    case "join":
      applyJoin(s, w, op, seq, h, claimsOn);
      return true;
    case "leave": {
      peerOf(s, w.peer).status = "left";
      endSeats(s, w.peer, w.epoch, h);
      if (claimsOn) {
        releaseWhere(s.claims, (c) => c.holder.peer === w.peer && c.holder.epoch === w.epoch, "stop", h);
        endGrantsIn(s.claims, { kind: "epoch_end", peer: w.peer, epoch: w.epoch });
      }
      return true;
    }
    case "seat_start": {
      const key = `${w.peer}/${w.epoch}/${op.seat_id}`;
      if (has(s.seats, key) && s.seats[key].status === "live") return false;
      s.seats[key] = { status: "live", permission_mode: op.permission_mode };
      return true;
    }
    case "seat_end": {
      const key = `${w.peer}/${w.epoch}/${op.seat_id}`;
      const cur = has(s.seats, key) ? s.seats[key] : void 0;
      if (cur === void 0 || cur.status !== "live") return false;
      s.seats[key] = { status: "ended", permission_mode: cur.permission_mode, ended_height: h };
      if (claimsOn) {
        releaseWhere(s.claims, (c) => c.holder.peer === w.peer && c.holder.epoch === w.epoch && c.holder.seat === op.seat_id, "seat_end", h);
        endGrantsIn(s.claims, { kind: "seat_end", peer: w.peer, epoch: w.epoch, seat: op.seat_id });
      }
      return true;
    }
    case "event": {
      if (CONFLICT_KINDS.has(op.kind) && has(s.events, op.cid)) return false;
      s.events[op.cid] = { kind: op.kind, refs: [...op.refs], reason_code: op.reason_code, op_id: op.id, height: h };
      return true;
    }
    case "caps":
      s.caps = { custom_refs: op.custom_refs, lease: op.lease, delete: op.delete, push_options: op.push_options, two_parent_ok: op.two_parent_ok };
      return true;
    case "save":
      s.last_save = { save_commit: op.save_commit, saved_live: op.saved_live, chain_base: op.chain_base, height: h };
      if (claimsOn) {
        const listed = new Set(op.released_claim_ids);
        releaseWhere(s.claims, (c, id) => listed.has(id) && c.holder.peer === w.peer && c.holder.epoch === w.epoch, "save", h);
      }
      return true;
    case "hold":
      return false;
    case "claim":
      return false;
    case "release":
      return false;
    default:
      return true;
  }
}
function applyRelease(s, w, op, h) {
  let n = 0;
  for (const cid of op.claim_ids) {
    const rec = has(s.claims, cid) ? s.claims[cid] : void 0;
    if (rec === void 0 || rec.state === "RELEASED") continue;
    if (rec.holder.peer !== w.peer || rec.holder.epoch !== w.epoch) continue;
    releaseRec(rec, op.reason, h);
    n += 1;
  }
  return n;
}
function releaseRec(rec, reason, h) {
  rec.state = "RELEASED";
  if (reason === void 0) delete rec.release_reason;
  else rec.release_reason = reason;
  rec.terminal_height = h;
  delete rec.grant;
}
function releaseWhere(claims, pick, reason, h) {
  let changed = false;
  for (const id of Object.keys(claims)) {
    const c = claims[id];
    if (c.state === "RELEASED" || !pick(c, id)) continue;
    releaseRec(c, reason, h);
    changed = true;
  }
  return changed;
}
var foldedHold = (s, holdId) => has(s.holds, holdId) ? s.holds[holdId] : void 0;
function applyClaimRow(s, w, op, line, c, inputs, plan, landedAt, answered) {
  if (inputs === null || plan === null) return null;
  const invalid = (claimReason, overlaps) => {
    const r = rejectionOf(s, op, "type");
    r.claimId = op.claim_id;
    if (overlaps !== void 0) r.overlaps = overlaps;
    r.claimReason = claimReason;
    return r;
  };
  const reservation = op.reserved_for_req !== void 0 ? reservationRequest(s, op, w, answered) : null;
  if (op.reserved_for_req !== void 0) {
    if (reservation === null) return invalid("reservation");
  } else {
    if (op.holder.peer !== w.peer) return invalid("validator");
    const seatKey2 = `${w.peer}/${w.epoch}/${op.holder.seat}`;
    const seat = has(s.seats, seatKey2) ? s.seats[seatKey2] : void 0;
    if (seat === void 0 || seat.status !== "live") return invalid("validator");
  }
  const holderPeer = reservation?.from.peer ?? w.peer;
  const holderEpoch = reservation?.from.epoch ?? w.epoch;
  if (op.anchor !== c.liveCode) return invalid("anchor");
  const entry = inputs.entries.get(`${c.liveCode}:${op.path}`);
  if (entry === void 0) {
    if (!isAbsentPathForm(op)) return invalid("base_blob");
  } else if (op.base_blob === null || op.base_blob !== entry.blob) {
    return invalid("base_blob");
  }
  for (const t of op.tombstones) {
    if (!(inputs.anchors.get(t.anchor) ?? []).includes(op.path)) return invalid("validator");
  }
  const cur = has(s.claims, op.claim_id) ? s.claims[op.claim_id] : void 0;
  if (cur !== void 0 && (cur.holder.peer !== holderPeer || cur.holder.seat !== op.holder.seat)) return invalid("validator");
  if (cur === void 0 && recordCount(s) >= CLAIM_RECORD_CAP) return invalid("validator");
  const landsAs = cur !== void 0 && cur.state === "HELD" ? cur.granularity : op.granularity;
  for (const slot of plan.slots.get(line) ?? []) {
    const rec2 = has(s.claims, slot.partner) ? s.claims[slot.partner] : void 0;
    if (rec2 === void 0 || !blocks(rec2)) continue;
    const at = landedAt.get(slot.partner);
    if (slot.line === null ? at !== void 0 : at !== slot.line) continue;
    if (rec2.granularity !== slot.granularity) continue;
    if (slot.opGranularity !== landsAs) continue;
    if (inputs.answers[slot.index] === true) return invalid("claim_overlap", slot.partner);
  }
  const held = cur !== void 0 && cur.state === "HELD";
  const rec = {
    path: op.path,
    anchor: op.anchor,
    base_blob: op.base_blob,
    ranges: op.ranges.map((r) => [r[0], r[1]]),
    tombstones: op.tombstones.map((t) => ({ anchor: t.anchor, ranges: t.ranges.map((r) => [r[0], r[1]]) })),
    granularity: held ? cur.granularity : op.granularity,
    label: { kind: op.label.kind, qualname: op.label.qualname, simple: op.label.simple, type: op.label.type, disc: op.label.disc },
    regionSpec: held ? cur.regionSpec : op.regionSpec,
    cs_id: op.cs_id,
    holder: held ? { ...cur.holder } : { peer: holderPeer, epoch: holderEpoch, seat: op.holder.seat, agent: op.holder.agent },
    op_id: held ? cur.op_id : op.id,
    state: "HELD"
  };
  if (held && cur.grant !== void 0) rec.grant = cur.grant;
  if (reservation !== null && op.reserved_for_req !== void 0) rec.reserved_for_req = op.reserved_for_req;
  s.claims[op.claim_id] = rec;
  landedAt.set(op.claim_id, line);
  return null;
}
var CLAIM_RECORD_CAP = 5e3;
function recordCount(s) {
  let ended = 0;
  for (const seat of Object.values(s.seats)) if (seat.status === "ended") ended++;
  return Object.keys(s.claims).length + Object.keys(s.requests).length + Object.keys(s.holds).length + Object.keys(s.events).length + Object.keys(s.notes).length + ended;
}
function applyHold(s, w, op, held, h) {
  const cur = foldedHold(s, op.hold_id);
  if (cur !== void 0 && cur.owner !== w.peer) return rejectionOf(s, op, "type");
  if ((cur?.rev ?? null) !== op.prev_rev) return rejectionOf(s, op, "prev_rev");
  const terminal = HOLD_TERMINAL.has(op.state);
  const wasTerminal = cur !== void 0 && HOLD_TERMINAL.has(cur.state);
  if (wasTerminal && !terminal) return rejectionOf(s, op, "type");
  if (op.local_only && held.has(op.hold_id)) return rejectionOf(s, op, "local_only_stub");
  if (!terminal && !op.local_only && op.paths.length > 0 && !held.has(op.hold_id)) return rejectionOf(s, op, "held_subtree");
  const entry = {
    rev: op.rev,
    kind: op.kind,
    residence: op.residence,
    state: op.state,
    offer: op.offer,
    guards: op.guards.map((g) => ({ name: g.name, class: g.class, owner: g.owner })),
    paths: [...op.paths],
    origin: op.origin,
    cs_ids: [...op.cs_ids],
    peer_authors: [...op.peer_authors],
    local_only: op.local_only,
    owner: cur?.owner ?? w.peer
  };
  if (terminal) entry.terminal_height = wasTerminal && cur.terminal_height !== void 0 ? cur.terminal_height : h;
  s.holds[op.hold_id] = entry;
  return null;
}
function rejectionOf(s, op, reason) {
  if (op.type !== "hold") return { opId: op.id, type: op.type, reason, holdId: null, foldedRev: null };
  return { opId: op.id, type: "hold", reason, holdId: op.hold_id, foldedRev: foldedHold(s, op.hold_id)?.rev ?? null };
}
function malformedRejection(s, line) {
  let v;
  try {
    v = JSON.parse(line);
  } catch {
    return null;
  }
  if (typeof v !== "object" || v === null || Array.isArray(v)) return null;
  const id = v["id"];
  const type = v["type"];
  if (typeof id !== "string" || parseOpId(id) === null) return null;
  if (type === "hold") {
    const hid = v["hold_id"];
    const holdId = typeof hid === "string" && validId("ulid", hid) ? hid : null;
    return { opId: id, type: "hold", reason: "validator", holdId, foldedRev: holdId === null ? null : foldedHold(s, holdId)?.rev ?? null };
  }
  return { opId: id, type: typeof type === "string" && OP_TYPES2.has(type) ? type : "unknown", reason: "type", holdId: null, foldedRev: null };
}
function reevaluateTeamRegionSpec(s) {
  const r = rankedSet(s);
  if (r.length === 0) return;
  const x = s.peers[r[0]].regionSpec;
  if (x !== s.teamRegionSpec && r.every((p) => s.peers[p].regionSpec === x)) s.teamRegionSpec = x;
}
function compactableHolds(s, h) {
  if (h % CHECKPOINT_EVERY !== 0) return [];
  const limit = h - COMPACT_AGE;
  return Object.keys(s.holds).filter((id) => {
    const x = s.holds[id];
    return HOLD_TERMINAL.has(x.state) && x.terminal_height !== void 0 && x.terminal_height <= limit;
  }).sort();
}
function compact(s, h) {
  const limit = h - COMPACT_AGE;
  for (const [cid, e] of Object.entries(s.events)) {
    if (e.height <= limit) delete s.events[cid];
  }
  for (const [id, c] of Object.entries(s.claims)) {
    if (c.state === "RELEASED" && c.terminal_height !== void 0 && c.terminal_height <= limit) delete s.claims[id];
  }
  const referenced = referencedSeats(s);
  for (const [key, seat] of Object.entries(s.seats)) {
    if (seat.status === "ended" && seat.ended_height !== void 0 && seat.ended_height <= limit && !referenced.has(key)) delete s.seats[key];
  }
  const dropped = compactableHolds(s, h);
  for (const id of dropped) delete s.holds[id];
  return dropped;
}
function countRecords(s) {
  return recordCount(s);
}
function referencedSeats(s) {
  const out = /* @__PURE__ */ new Set();
  for (const c of Object.values(s.claims)) {
    if (c.state === "RELEASED") continue;
    out.add(`${c.holder.peer}/${c.holder.epoch}/${c.holder.seat}`);
    if (c.grant !== void 0) out.add(`${c.grant.grantee.peer}/${c.grant.grantee.epoch}/${c.grant.grantee.seat}`);
  }
  for (const r of Object.values(s.requests)) {
    if (!isObj2(r) || has(r, "terminal_height")) continue;
    for (const k of ["from", "to_holder"]) {
      const x = r[k];
      if (isObj2(x) && typeof x["peer"] === "string" && typeof x["epoch"] === "string" && typeof x["seat"] === "string") out.add(`${x["peer"]}/${x["epoch"]}/${x["seat"]}`);
    }
  }
  return out;
}
function foldCommit(prev, c, self, inputs = null) {
  const s = structuredClone(prev);
  const h = prev.height + 1;
  s.height = h;
  const ownRejections = [];
  const landedOwnOpIds = [];
  const opVerdicts = c.opsLines.map((_, line) => ({ line, opId: null, type: "unknown", verdict: "rejected", reason: "generic" }));
  const proto = isInt2(c.protocol.proto, 0) ? c.protocol.proto : 0;
  s.proto = proto;
  const w = validWriter(c.writer);
  if (w !== null) {
    const own2 = w.peer === self;
    const held = new Set(Array.isArray(c.heldIds) ? c.heldIds : []);
    let prevSeq = 0;
    let bytes2 = 0;
    let plan = null;
    const landedAt = /* @__PURE__ */ new Map();
    const answered = [];
    const claimsOn = inputs !== null;
    const n = Math.min(c.opsLines.length, OPS_MAX_LINES);
    for (let i = 0; i < n; i++) {
      const line = c.opsLines[i];
      bytes2 += Buffer.byteLength(line, "utf8") + 1;
      if (bytes2 > OPS_MAX_BYTES) break;
      const op = parseOpLine(line);
      if (op === null) {
        opVerdicts[i] = { line: i, opId: null, type: "unknown", verdict: "rejected", reason: "malformed" };
        const r = own2 ? malformedRejection(s, line) : null;
        if (r !== null) ownRejections.push(r);
        continue;
      }
      const id = parseOpId(op.id);
      if (id === null) {
        opVerdicts[i] = { line: i, opId: null, type: "unknown", verdict: "rejected", reason: "malformed" };
        continue;
      }
      const ok = genericOk(s, w, id, prevSeq, op.type);
      if (id.peer === w.peer && id.epoch === w.epoch && id.seq > prevSeq) prevSeq = id.seq;
      if (!ok) {
        opVerdicts[i] = { line: i, opId: op.id, type: op.type, verdict: "rejected", reason: "generic" };
        if (own2) ownRejections.push(rejectionOf(s, op, "generic"));
        continue;
      }
      if (inputs === null && (op.type === "claim" || op.type === "release")) {
        opVerdicts[i] = { line: i, opId: op.id, type: op.type, verdict: "unfolded" };
        if (own2) landedOwnOpIds.push(op.id);
        continue;
      }
      let rejected;
      if (op.type === "hold") rejected = applyHold(s, w, op, held, h);
      else if (op.type === "claim") {
        plan ??= inputs === null ? null : claimPairPlan(prev, c);
        rejected = applyClaimRow(s, w, op, i, c, inputs, plan, landedAt, answered);
      } else if (op.type === "release") rejected = applyRelease(s, w, op, h) > 0 ? null : rejectionOf(s, op, "type");
      else rejected = applyOp(s, w, op, id.seq, h, claimsOn) ? null : rejectionOf(s, op, "type");
      if (rejected !== null) {
        opVerdicts[i] = { line: i, opId: op.id, type: op.type, verdict: "rejected", reason: "type" };
        if (own2) ownRejections.push(rejected);
        continue;
      }
      opVerdicts[i] = { line: i, opId: op.id, type: op.type, verdict: PLAN2_FOLDED_TYPES.has(op.type) ? "effective" : "unfolded" };
      if (own2) landedOwnOpIds.push(op.id);
    }
    if (claimsOn && Array.isArray(c.cs)) {
      const closed = /* @__PURE__ */ new Set();
      for (const t of c.cs) if (t.state === "closed") closed.add(t.csId);
      if (closed.size > 0) endLandedGrants(s.claims, w.peer, closed);
    }
    const rec = peerOf(s, w.peer);
    if (rec !== void 0) {
      rec.last_height = h;
      if (rec.epoch === w.epoch) rec.last_seq = Math.max(rec.last_seq, w.seq);
    }
  }
  reevaluateTeamRegionSpec(s);
  const compactedHolds = h % CHECKPOINT_EVERY === 0 ? compact(s, h) : [];
  s.record_count = countRecords(s);
  return { state: s, ownRejections, landedOwnOpIds, protoMismatch: proto !== PROTO, compactedHolds, opVerdicts };
}
function serializeFold(s) {
  return canonicalBytes(s);
}
var STATE_KEYS = ["caps", "claims", "events", "height", "holds", "last_save", "notes", "peers", "proto", "record_count", "requests", "seats", "teamRegionSpec", "v"];
var PEER_KEYS = ["coauthor_optin", "config_fingerprint", "display", "epoch", "last_height", "last_seq", "plugin_sha", "plugin_version", "regionSpec", "retired_epochs", "status"];
var CAPS_KEYS = ["custom_refs", "delete", "lease", "push_options", "two_parent_ok"];
var EVENT_KEYS = ["height", "kind", "op_id", "reason_code", "refs"];
var SAVE_KEYS = ["chain_base", "height", "save_commit", "saved_live"];
var PEER_STATUS = /* @__PURE__ */ new Set(["active", "left", "absent"]);
function isObj2(v) {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
function keysAre(o, keys) {
  const k = Object.keys(o).sort();
  return k.length === keys.length && k.every((x, i) => x === keys[i]);
}
var isStrArray2 = (v) => Array.isArray(v) && v.every((x) => typeof x === "string");
function toPeer(v) {
  if (!isObj2(v) || !keysAre(v, PEER_KEYS)) return null;
  const { epoch, status, retired_epochs: retired, display, plugin_version: pv, plugin_sha: ps, regionSpec, config_fingerprint: cf, coauthor_optin: co, last_seq: ls, last_height: lh } = v;
  if (typeof epoch !== "string" || !validId("hex128", epoch) || typeof status !== "string" || !PEER_STATUS.has(status)) return null;
  if (!isStrArray2(retired) || !retired.every((e) => validId("hex128", e))) return null;
  if (typeof display !== "string" || typeof pv !== "string" || typeof ps !== "string" || typeof regionSpec !== "string") return null;
  if (co !== false && typeof co !== "string") return null;
  if (!isInt2(ls, 0) || !isInt2(lh, -1)) return null;
  return {
    epoch,
    status,
    retired_epochs: retired,
    display,
    plugin_version: pv,
    plugin_sha: ps,
    regionSpec,
    config_fingerprint: cf,
    coauthor_optin: co,
    last_seq: ls,
    last_height: lh
  };
}
function toSeat(v) {
  if (!isObj2(v) || typeof v["permission_mode"] !== "string") return null;
  if (v["status"] === "live" && keysAre(v, ["permission_mode", "status"])) return { status: "live", permission_mode: v["permission_mode"] };
  if (v["status"] === "ended" && keysAre(v, ["ended_height", "permission_mode", "status"]) && isInt2(v["ended_height"], 0)) {
    return { status: "ended", permission_mode: v["permission_mode"], ended_height: v["ended_height"] };
  }
  return null;
}
function toEvent(v) {
  if (!isObj2(v) || !keysAre(v, EVENT_KEYS)) return null;
  const { kind, refs, reason_code: rc, op_id: opId, height } = v;
  if (typeof kind !== "string" || !EVENT_KINDS3.has(kind) || !isStrArray2(refs)) return null;
  if (typeof rc !== "string" || !REASON_CODE_RE.test(rc) || typeof opId !== "string" || !validId("op", opId) || !isInt2(height, 0)) return null;
  return { kind, refs, reason_code: rc, op_id: opId, height };
}
var HOLD_KEYS = ["cs_ids", "guards", "kind", "local_only", "offer", "origin", "owner", "paths", "peer_authors", "residence", "rev", "state"];
var TERMINAL_HOLD_KEYS = [...HOLD_KEYS, "terminal_height"].sort();
function toHold(v) {
  if (!isObj2(v) || typeof v["state"] !== "string") return null;
  const terminal = HOLD_TERMINAL.has(v["state"]);
  if (!keysAre(v, terminal ? TERMINAL_HOLD_KEYS : HOLD_KEYS)) return null;
  const f = parseHoldFields(v);
  const owner = v["owner"];
  if (f === null || typeof owner !== "string" || !validId("hex128", owner)) return null;
  const entry = { ...f, owner };
  if (terminal) {
    const th = v["terminal_height"];
    if (!isInt2(th, 0)) return null;
    entry.terminal_height = th;
  }
  return entry;
}
var claimRangesOk = (rs) => {
  for (const r of rs) {
    if (!Array.isArray(r) || r.length !== 2 || !isInt2(r[0], 1) || !isInt2(r[1], 1) || r[0] > r[1]) return false;
  }
  for (let i = 1; i < rs.length; i++) {
    if (!(rs[i - 1][1] < rs[i][0])) return false;
  }
  return true;
};
var CLAIM_REC_KEYS = ["anchor", "base_blob", "cs_id", "granularity", "holder", "label", "op_id", "path", "ranges", "regionSpec", "state", "tombstones"];
var CLAIM_REC_OPTIONAL = /* @__PURE__ */ new Set(["grant", "reserved_for_req", "release_reason", "terminal_height"]);
var CLAIM_LABEL_KEYS = ["disc", "kind", "qualname", "simple", "type"];
var CLAIM_HOLDER_KEYS = ["agent", "epoch", "peer", "seat"];
var TOMBSTONE_KEYS = ["anchor", "ranges"];
var GRANT_KEYS = ["cs_id", "grantee", "req_id", "since_height"];
var GRANTEE_KEYS = ["epoch", "peer", "seat"];
function toClaimRec(v) {
  if (!isObj2(v)) return null;
  for (const k of Object.keys(v)) if (!CLAIM_REC_KEYS.includes(k) && !CLAIM_REC_OPTIONAL.has(k)) return null;
  for (const k of CLAIM_REC_KEYS) if (!has(v, k)) return null;
  const { path: path2, anchor, base_blob: baseBlob, ranges, tombstones, granularity, label, regionSpec, cs_id: csId, holder, op_id: opId, state } = v;
  if (typeof path2 !== "string" || !validPathSyntax(path2)) return null;
  if (typeof anchor !== "string" || !isOid(anchor)) return null;
  if (baseBlob !== null && (typeof baseBlob !== "string" || !isOid(baseBlob))) return null;
  if (!Array.isArray(ranges) || !claimRangesOk(ranges)) return null;
  if (!Array.isArray(tombstones)) return null;
  for (const t of tombstones) {
    if (!isObj2(t) || !keysAre(t, TOMBSTONE_KEYS) || typeof t["anchor"] !== "string" || !isOid(t["anchor"]) || !Array.isArray(t["ranges"])) return null;
    if (!claimRangesOk(t["ranges"])) return null;
  }
  if (granularity !== "symbol" && granularity !== "block" && granularity !== "file") return null;
  if (!isObj2(label) || !keysAre(label, CLAIM_LABEL_KEYS) || !CLAIM_LABEL_KEYS.every((k) => typeof label[k] === "string")) return null;
  if (typeof regionSpec !== "string") return null;
  if (typeof csId !== "string" || !validId("cs", csId)) return null;
  if (!isObj2(holder) || !keysAre(holder, CLAIM_HOLDER_KEYS)) return null;
  const hp = holder["peer"];
  const he = holder["epoch"];
  const hs = holder["seat"];
  const ha = holder["agent"];
  if (typeof hp !== "string" || !validId("hex128", hp) || typeof he !== "string" || !validId("hex128", he)) return null;
  if (typeof hs !== "string" || !validId("hex128", hs)) return null;
  if (typeof ha !== "string" || ha.length === 0 || ha.length > 64) return null;
  if (typeof opId !== "string" || !validId("op", opId)) return null;
  if (state !== "HELD" && state !== "STALE" && state !== "RELEASED") return null;
  const l = label;
  const rec = {
    path: path2,
    anchor,
    base_blob: baseBlob,
    ranges: ranges.map((r) => [r[0], r[1]]),
    tombstones: tombstones.map((t) => ({
      anchor: t.anchor,
      ranges: t.ranges.map((r) => [r[0], r[1]])
    })),
    granularity,
    label: { kind: l["kind"], qualname: l["qualname"], simple: l["simple"], type: l["type"], disc: l["disc"] },
    regionSpec,
    cs_id: csId,
    holder: { peer: hp, epoch: he, seat: hs, agent: ha },
    op_id: opId,
    state
  };
  if (state === "RELEASED") {
    if (has(v, "release_reason")) {
      const rr = v["release_reason"];
      if (typeof rr !== "string" || !(rr === "superseded" || CLAIM_RELEASE_REASONS.has(rr))) return null;
      rec.release_reason = rr;
    }
    if (!isInt2(v["terminal_height"], 0)) return null;
    rec.terminal_height = v["terminal_height"];
  } else if (has(v, "release_reason") || has(v, "terminal_height")) {
    return null;
  }
  if (has(v, "reserved_for_req")) {
    const res = v["reserved_for_req"];
    if (typeof res !== "string" || !validId("ulid", res)) return null;
    rec.reserved_for_req = res;
  }
  if (has(v, "grant")) {
    const g = v["grant"];
    if (!isObj2(g) || !keysAre(g, GRANT_KEYS)) return null;
    const gr = g["req_id"];
    const ge = g["grantee"];
    const gc = g["cs_id"];
    const sh = g["since_height"];
    if (typeof gr !== "string" || !validId("ulid", gr)) return null;
    if (!isObj2(ge) || !keysAre(ge, GRANTEE_KEYS)) return null;
    const gp = ge["peer"];
    const gep = ge["epoch"];
    const gs = ge["seat"];
    if (typeof gp !== "string" || !validId("hex128", gp) || typeof gep !== "string" || !validId("hex128", gep) || typeof gs !== "string" || !validId("hex128", gs)) return null;
    if (typeof gc !== "string" || !validId("cs", gc) || !isInt2(sh, 0)) return null;
    rec.grant = { req_id: gr, grantee: { peer: gp, epoch: gep, seat: gs }, cs_id: gc, since_height: sh };
  }
  return rec;
}
function toRecord(v, keyOk, conv) {
  if (!isObj2(v)) return null;
  const out = {};
  for (const [k, x] of Object.entries(v)) {
    if (!keyOk(k)) return null;
    const t = conv(x);
    if (t === null) return null;
    out[k] = t;
  }
  return out;
}
var seatKeyOk = (k) => {
  const parts = k.split("/");
  return parts.length === 3 && parts.every((p) => validId("hex128", p));
};
function toFoldState(v) {
  if (!isObj2(v) || !keysAre(v, STATE_KEYS)) return null;
  if (v["v"] !== 1 || !isInt2(v["height"], -1) || !isInt2(v["proto"], 0) || typeof v["teamRegionSpec"] !== "string" || !isInt2(v["record_count"], 0)) return null;
  const capsV = v["caps"];
  let caps = null;
  if (capsV !== null) {
    if (!isObj2(capsV) || !keysAre(capsV, CAPS_KEYS) || !CAPS_KEYS.every((k) => typeof capsV[k] === "boolean")) return null;
    caps = { custom_refs: capsV["custom_refs"], lease: capsV["lease"], delete: capsV["delete"], push_options: capsV["push_options"], two_parent_ok: capsV["two_parent_ok"] };
  }
  const saveV = v["last_save"];
  let lastSave = null;
  if (saveV !== null) {
    if (!isObj2(saveV) || !keysAre(saveV, SAVE_KEYS) || !isOid(saveV["save_commit"]) || !isOid(saveV["saved_live"]) || !isOid(saveV["chain_base"]) || !isInt2(saveV["height"], 0)) return null;
    lastSave = { save_commit: saveV["save_commit"], saved_live: saveV["saved_live"], chain_base: saveV["chain_base"], height: saveV["height"] };
  }
  const peers = toRecord(v["peers"], (k) => validId("hex128", k), toPeer);
  const seats = toRecord(v["seats"], seatKeyOk, toSeat);
  const events = toRecord(v["events"], (k) => CID_RE2.test(k), toEvent);
  const opaque2 = (x) => isObj2(x) ? x : null;
  const claims = toRecord(v["claims"], (k) => validId("claim", k), toClaimRec);
  const requests = opaque2(v["requests"]);
  const holds = toRecord(v["holds"], (k) => validId("ulid", k), toHold);
  const notes = opaque2(v["notes"]);
  if (peers === null || seats === null || events === null || claims === null || requests === null || holds === null || notes === null) return null;
  const s = {
    v: 1,
    height: v["height"],
    proto: v["proto"],
    teamRegionSpec: v["teamRegionSpec"],
    caps,
    peers,
    seats,
    claims,
    requests,
    holds,
    notes,
    events,
    last_save: lastSave,
    record_count: v["record_count"]
  };
  return countRecords(s) === s.record_count && !datedAbove(s) ? s : null;
}
function datedAbove(s) {
  const h = s.height;
  if (s.last_save !== null && s.last_save.height > h) return true;
  if (Object.values(s.events).some((e) => e.height > h)) return true;
  if (Object.values(s.seats).some((x) => x.ended_height !== void 0 && x.ended_height > h)) return true;
  if (Object.values(s.claims).some((c) => (c.terminal_height ?? -1) > h || (c.grant?.since_height ?? -1) > h)) return true;
  return Object.values(s.peers).some((p) => p.last_height > h);
}
function parseFold(buf) {
  try {
    const s = toFoldState(JSON.parse(buf.toString("utf8")));
    return s !== null && serializeFold(s).equals(buf) ? s : null;
  } catch {
    return null;
  }
}
function liveSet(s) {
  return Object.keys(s.peers).filter((p) => s.peers[p].status === "active").sort();
}
function rankedSet(s) {
  return liveSet(s).filter((p) => s.height - s.peers[p].last_height < K_EVICT);
}
var READ_CACHE_MAX_BYTES = 16 * 1048576;
var blocks = (r) => r.state === "HELD";
function claimPairPlan(prev, c) {
  const trees = [];
  const anchors = [];
  const pairs = [];
  const slots = /* @__PURE__ */ new Map();
  const w = validWriter(c.writer);
  if (w === null) return { needs: { trees, anchors, pairs }, slots };
  const claimOps = [];
  let bytes2 = 0;
  const n = Math.min(c.opsLines.length, OPS_MAX_LINES);
  for (let i = 0; i < n; i++) {
    const l = c.opsLines[i];
    bytes2 += Buffer.byteLength(l, "utf8") + 1;
    if (bytes2 > OPS_MAX_BYTES) break;
    const op = parseOpLine(l);
    if (op !== null && op.type === "claim" && op.holder.peer === w.peer && op.anchor === c.liveCode) claimOps.push({ op, line: i });
  }
  if (claimOps.length === 0) return { needs: { trees, anchors, pairs }, slots };
  const treeKeys = /* @__PURE__ */ new Set();
  const tree = (t, path2) => {
    const k = `${t}:${path2}`;
    if (treeKeys.has(k)) return;
    treeKeys.add(k);
    trees.push([t, path2]);
  };
  const anchorSet = /* @__PURE__ */ new Set();
  const tombReads = (path2, ts) => {
    for (const t of ts) {
      tree(t.anchor, path2);
      if (!anchorSet.has(t.anchor)) {
        anchorSet.add(t.anchor);
        anchors.push(t.anchor);
      }
    }
  };
  const tombs = (ts) => ts.map((t) => ({ anchor: t.anchor, ranges: t.ranges.map((r) => [r[0], r[1]]) }));
  const recSides = /* @__PURE__ */ new Map();
  const recSide = (id, r) => {
    let s = recSides.get(id);
    if (s === void 0) {
      s = {
        claimId: id,
        kind: "record",
        anchorTree: r.anchor,
        path: r.path,
        granularity: r.granularity,
        anchorBlob: r.base_blob,
        ranges: r.ranges.map((x) => [x[0], x[1]]),
        tombstones: tombs(r.tombstones)
      };
      recSides.set(id, s);
      tombReads(r.path, r.tombstones);
    }
    return s;
  };
  const opSides = /* @__PURE__ */ new Map();
  const opSide = (op, line, granularity = op.granularity) => {
    const key = `${line}/${granularity}`;
    let s = opSides.get(key);
    if (s === void 0) {
      s = {
        claimId: op.claim_id,
        kind: "op",
        anchorTree: c.liveCode,
        path: op.path,
        granularity,
        anchorBlob: op.base_blob,
        ranges: op.ranges.map((r) => [r[0], r[1]]),
        tombstones: tombs(op.tombstones)
      };
      opSides.set(key, s);
    }
    return s;
  };
  const push2 = (line, c1, c2, partner, partnerLine) => {
    const list = slots.get(line) ?? [];
    list.push({ index: pairs.length, partner, line: partnerLine, granularity: c1.granularity, opGranularity: c2.granularity });
    pairs.push([c1, c2]);
    list.push({ index: pairs.length, partner, line: partnerLine, granularity: c1.granularity, opGranularity: c2.granularity });
    pairs.push([c2, c1]);
    slots.set(line, list);
  };
  const held = /* @__PURE__ */ new Map();
  for (const id of Object.keys(prev.claims).sort()) {
    const r = prev.claims[id];
    if (!blocks(r)) continue;
    const list = held.get(r.path) ?? [];
    list.push([id, r]);
    held.set(r.path, list);
  }
  const grans = /* @__PURE__ */ new Map();
  const opGrans = [];
  for (const { op } of claimOps) {
    const key = `${op.claim_id}/${op.holder.seat}`;
    const g = /* @__PURE__ */ new Set([op.granularity]);
    const r = has(prev.claims, op.claim_id) ? prev.claims[op.claim_id] : void 0;
    if (r !== void 0 && blocks(r) && r.holder.peer === w.peer && r.holder.seat === op.holder.seat) g.add(r.granularity);
    for (const x of grans.get(key) ?? []) g.add(x);
    grans.set(key, /* @__PURE__ */ new Set([...grans.get(key) ?? [], ...g]));
    opGrans.push(g);
  }
  for (const [k, { op, line }] of claimOps.entries()) {
    tree(c.liveCode, op.path);
    tombReads(op.path, op.tombstones);
    const mine = `${w.peer}/${op.holder.seat}`;
    const mineGrans = [...opGrans[k]].sort();
    for (const [id, r] of held.get(op.path) ?? []) {
      if (id === op.claim_id || `${r.holder.peer}/${r.holder.seat}` === mine) continue;
      const c1 = recSide(id, r);
      for (const g2 of mineGrans) push2(line, c1, opSide(op, line, g2), id, null);
    }
    for (const [e, earlier] of claimOps.slice(0, k).entries()) {
      if (earlier.op.path !== op.path || earlier.op.holder.seat === op.holder.seat || earlier.op.claim_id === op.claim_id) continue;
      for (const g of [...opGrans[e]].sort()) {
        for (const g2 of mineGrans) push2(line, opSide(earlier.op, earlier.line, g), opSide(op, line, g2), earlier.op.claim_id, earlier.line);
      }
    }
  }
  return { needs: { trees, anchors, pairs }, slots };
}
function grantEnds(c, id, cause) {
  const g = c.grant;
  if (g === void 0) return false;
  switch (cause.kind) {
    case "landed":
      return g.grantee.peer === cause.peer && g.cs_id === cause.csId;
    case "returned":
      return g.req_id === cause.reqId;
    case "seat_end":
      return g.grantee.peer === cause.peer && g.grantee.epoch === cause.epoch && g.grantee.seat === cause.seat;
    case "epoch_end":
      return g.grantee.peer === cause.peer && g.grantee.epoch === cause.epoch;
    case "released":
      return id === cause.claimId;
  }
}
function endLandedGrants(claims, peer, closed) {
  for (const c of Object.values(claims)) {
    if (c.grant !== void 0 && c.grant.grantee.peer === peer && closed.has(c.grant.cs_id)) delete c.grant;
  }
}
function endGrantsIn(claims, cause) {
  let changed = false;
  for (const id of Object.keys(claims)) {
    const c = claims[id];
    if (!grantEnds(c, id, cause)) continue;
    delete c.grant;
    changed = true;
  }
  return changed;
}
function partiesOf(v) {
  if (!isObj2(v)) return null;
  const seatOf = (x) => isObj2(x) && typeof x["peer"] === "string" && typeof x["epoch"] === "string" && typeof x["seat"] === "string" ? { peer: x["peer"], epoch: x["epoch"], seat: x["seat"] } : null;
  const from = seatOf(v["from"]);
  const toHolder = seatOf(v["to_holder"]);
  const reqId = v["req_id"];
  return from === null || toHolder === null || typeof reqId !== "string" ? null : { reqId, from, toHolder };
}
function reservationRequest(s, op, w, earlierInCommit) {
  const r = op.reserved_for_req;
  if (r === void 0) return null;
  if (!earlierInCommit.some((a) => a.reqId === r && a.kind === "release" && a.writerPeer === w.peer)) return null;
  for (const key of Object.keys(s.requests).sort()) {
    if (!key.startsWith(`${r}|`)) continue;
    const q = partiesOf(s.requests[key]);
    if (q === null || q.reqId !== r || q.toHolder.peer !== w.peer) continue;
    if (q.from.peer !== op.holder.peer || q.from.seat !== op.holder.seat) continue;
    const seat = `${q.from.peer}/${q.from.epoch}/${q.from.seat}`;
    if (has(s.seats, seat) && s.seats[seat].status === "live") return q;
  }
  return null;
}

// src/viz/model/frame.ts
var ZERO_PEER = "00000000000000000000000000000000";
function toDraft(o) {
  const d = {
    liveCode: parseOid(o.liveCode),
    writer: o.writer === null ? null : { peer: o.writer.peer, epoch: o.writer.epoch, seq: o.writer.seq },
    cs: o.cs.map((c) => ({ csId: c.csId, state: c.state, seq: c.seq, origin: c.origin, checks: c.checks, paths: c.paths })),
    protocol: { proto: o.protocol.proto, regionSpec: o.protocol.regionSpec, budget: o.protocol.budget, G_s: o.protocol.G_s, S_s: o.protocol.S_s },
    opsLines: [...o.opsLines],
    checkpoint: o.checkpoint,
    heldIds: [...o.heldIds]
  };
  return d;
}
function noopDraft(prev) {
  return toDraft({ liveCode: prev.liveCode, writer: null, cs: [], protocol: prev.protocol, opsLines: [], checkpoint: null, heldIds: [] });
}
function foldFrame(prev, x, self) {
  if (x.height !== prev.height + 1) throw new RangeError(`foldFrame: a frame at height ${x.height} does not follow a state at height ${prev.height}`);
  const r = foldCommit(prev, x.draft, self);
  const after = r.state;
  const cp = x.draft.checkpoint;
  const checkpoint = cp !== null && x.height % CHECKPOINT_EVERY === 0 ? serializeFold(after).equals(cp) ? "match" : "mismatch" : null;
  const ops = r.opVerdicts.map((v) => {
    const op = v.opId === null ? null : parseOpLine(x.draft.opsLines[v.line]);
    return { line: v.line, type: v.type, op: op === null ? null : op, verdict: v.verdict };
  });
  const code = x.height === 0 ? { changed: false, shape: x.code.shape, seats: [...x.code.seats], base: x.code.base } : { changed: x.code.changed, shape: x.code.changed ? x.code.shape : null, seats: [...x.code.seats], base: x.code.base };
  const w = x.draft.writer;
  return {
    height: x.height,
    oid: x.oid,
    writer: w === null ? null : { peer: w.peer, epoch: w.epoch, seq: w.seq },
    cs: x.draft.cs.map((c) => ({ ...c })),
    csPaths: x.csPaths,
    code,
    ops,
    before: prev,
    after,
    protoMismatch: r.protoMismatch,
    checkpoint,
    malformed: x.malformed
  };
}

// src/viz/model/timeline.ts
import { createHash as createHash4 } from "node:crypto";

// src/board/csActor.ts
function counter(s) {
  const n = Number(s);
  return Number.isSafeInteger(n) && n >= 1 && String(n) === s ? n : null;
}
function parseCsActor(csId) {
  if (typeof csId !== "string" || !validId("cs", csId)) return null;
  const parts = csId.split("/");
  if (parts.length === 3) {
    const n = counter(parts[2]);
    return n === null ? null : { kind: "human", peer: parts[0], n };
  }
  const turnSeq = counter(parts[1]);
  return turnSeq === null ? null : { kind: "seat", seat: parts[0], turnSeq };
}

// src/viz/model/cards.ts
var CARD_GROUP = Object.freeze(
  Object.assign(/* @__PURE__ */ Object.create(null), {
    UI_VIZ_CARD_REQUEST: "conversation",
    UI_VIZ_CARD_ANSWER: "conversation",
    UI_VIZ_CARD_NOTE: "conversation",
    UI_VIZ_CARD_JOIN: "conversation",
    UI_VIZ_CARD_REJOIN: "conversation",
    UI_VIZ_CARD_LEAVE: "conversation",
    UI_VIZ_CARD_SEAT_START: "conversation",
    UI_VIZ_CARD_SEAT_END: "conversation",
    UI_VIZ_CARD_ABSENT: "conversation",
    UI_VIZ_CARD_K4: "conflict",
    UI_VIZ_CARD_CONFLICT: "conflict",
    UI_VIZ_CARD_BREACH: "conflict",
    UI_VIZ_CARD_PUBLISH: "activity",
    UI_VIZ_CARD_ROOM_OPEN: "system",
    UI_VIZ_CARD_VERSION: "system",
    UI_VIZ_CARD_RULES: "system",
    UI_VIZ_CARD_HEALTH: "system",
    UI_VIZ_CARD_FREEZE: "system",
    UI_VIZ_CARD_THAW: "system",
    UI_VIZ_CARD_SLOWED: "system",
    UI_VIZ_CARD_NONRETRYABLE: "system",
    UI_VIZ_CARD_SAVE: "system",
    UI_VIZ_CARD_BASE_MOVE: "system",
    UI_VIZ_CARD_BOARD_FULL: "system"
  })
);
var copyActor3 = (a) => "peer" in a ? { peer: a.peer } : { seat: a.seat };
var conflictId = (e) => e.source === "event" ? e.cid === null ? null : `C${e.cid}` : e.holdId === null ? null : e.holdId.slice(0, 8);
var conflictFacts = (e) => ({ actor: copyActor3(e.on), desks: e.desk === null ? [] : [e.desk], displayId: conflictId(e) });
function cardOf(e, row) {
  switch (row) {
    case "genesis":
      return e.kind === "room_open" ? { code: "UI_VIZ_CARD_ROOM_OPEN", facts: {} } : null;
    case "join_new":
    case "join_back":
      return e.kind === "person_enter" ? { code: "UI_VIZ_CARD_JOIN", facts: { actor: { peer: e.peer } } } : null;
    case "join_epoch":
      return e.kind === "person_respawn" ? { code: "UI_VIZ_CARD_REJOIN", facts: { actor: { peer: e.peer } } } : null;
    case "join_version":
      return e.kind === "person_badge" && e.badge === "version" ? { code: "UI_VIZ_CARD_VERSION", facts: { actor: copyActor3(e.actor) } } : null;
    case "join_rules":
    case "rules_change":
      return e.kind === "person_badge" && e.badge === "rules" && e.on ? { code: "UI_VIZ_CARD_RULES", facts: { actor: copyActor3(e.actor) } } : null;
    case "leave":
      return e.kind === "person_exit" ? { code: "UI_VIZ_CARD_LEAVE", facts: { actor: { peer: e.peer } } } : null;
    case "seat_start":
      return e.kind === "pet_spawn" ? { code: "UI_VIZ_CARD_SEAT_START", facts: { actor: { seat: e.seat } } } : null;
    case "seat_end":
      return e.kind === "pet_poof" ? { code: "UI_VIZ_CARD_SEAT_END", facts: { actor: { seat: e.seat } } } : null;
    case "publish_cs":
    case "publish_big":
    case "publish_nocs":
      return e.kind === "publish" ? { code: "UI_VIZ_CARD_PUBLISH", facts: { actor: copyActor3(e.actor), paths: [...e.paths], n: e.n, desks: [e.target, ...e.others] } } : null;
    case "base_move":
      return e.kind === "room_sign" ? { code: "UI_VIZ_CARD_BASE_MOVE", facts: {} } : null;
    case "freeze":
      return e.kind === "person_freeze" ? { code: "UI_VIZ_CARD_FREEZE", facts: { actor: { peer: e.peer }, detail: e.reasonCode } } : null;
    case "unfreeze":
      return e.kind === "person_thaw" ? { code: "UI_VIZ_CARD_THAW", facts: { actor: { peer: e.peer } } } : null;
    case "slowed":
      return e.kind === "person_slowed" ? { code: "UI_VIZ_CARD_SLOWED", facts: { actor: { peer: e.peer } } } : null;
    case "board_full":
      return e.kind === "room_badge" && e.level === "full" ? { code: "UI_VIZ_CARD_BOARD_FULL", facts: {} } : null;
    case "health_other":
      return e.kind === "person_badge" && e.badge === "health" ? { code: "UI_VIZ_CARD_HEALTH", facts: { actor: copyActor3(e.actor), detail: e.code } } : null;
    case "nonretryable":
      return e.kind === "person_bang" ? { code: "UI_VIZ_CARD_NONRETRYABLE", facts: { actor: { peer: e.peer } } } : null;
    case "hold_k4":
      return e.kind === "conflict" ? { code: "UI_VIZ_CARD_K4", facts: conflictFacts(e) } : null;
    case "hold_claim":
    case "hold_t0":
    case "event_k":
      return e.kind === "conflict" ? { code: "UI_VIZ_CARD_CONFLICT", facts: conflictFacts(e) } : null;
    case "hold_breach":
    case "event_breach":
      return e.kind === "conflict" ? { code: "UI_VIZ_CARD_BREACH", facts: conflictFacts(e) } : null;
    case "request":
      return e.kind === "request_open" ? { code: "UI_VIZ_CARD_REQUEST", facts: { actor: copyActor3(e.from), target: copyActor3(e.holder), desks: [e.desk], displayId: e.request, text: e.note } } : null;
    case "answer":
      return e.kind === "answer" ? { code: "UI_VIZ_CARD_ANSWER", facts: { actor: copyActor3(e.holder), parent: e.request, text: e.note, detail: e.verb } } : null;
    case "note":
      return e.kind === "note" ? { code: "UI_VIZ_CARD_NOTE", facts: { actor: copyActor3(e.actor), parent: e.target !== null && "request" in e.target ? e.target.request : null, text: e.text } } : null;
    case "presume_absent":
      return e.kind === "person_absent" ? { code: "UI_VIZ_CARD_ABSENT", facts: { actor: { peer: e.peer } } } : null;
    case "save":
      return e.kind === "save" ? { code: "UI_VIZ_CARD_SAVE", facts: { actor: { peer: e.peer }, desks: [...e.desks] } } : null;
    // Uncarded rows (12 §3.4 "—"): credit badges, footprint spawns, every parcel transition, claims, reservations, grants,
    // request statuses (a chip on the request card), ghosts and relaxed poses.
    case "join_credit":
    case "seat_footprint":
    case "hold_other":
    case "claim_new":
    case "claim_reanchor":
    case "claim_stale":
    case "release":
    case "reserve":
    case "grant":
    case "request_status":
    case "ghost":
    case "relaxed":
      return null;
  }
}
function cardFor(e, row) {
  const c = cardOf(e, row);
  if (c === null) return null;
  const group = CARD_GROUP[c.code];
  if (group === void 0) return null;
  const f = c.facts;
  return {
    id: `${e.height}.${e.sub}.${e.k}`,
    at: { height: e.height, sub: e.sub, k: e.k },
    group,
    code: c.code,
    actor: f.actor ?? null,
    target: f.target ?? null,
    paths: f.paths ?? [],
    n: f.n ?? 0,
    desks: f.desks ?? [],
    displayId: f.displayId ?? null,
    parent: f.parent ?? null,
    label: f.label ?? null,
    text: f.text ?? null,
    detail: f.detail ?? null
  };
}

// src/viz/model/start.ts
var HOST_THROTTLED = "HOST_THROTTLED";
var BOARD_NEAR_FULL = 4e3;
var BOARD_FULL = 5e3;
var SLOWED_HEIGHTS = 180;
function ownerOfSeatKey(seat) {
  const i = seat.indexOf("/");
  return i < 0 ? seat : seat.slice(0, i);
}
function writerOf(e) {
  const id = parseOpId(e.op_id);
  return id === null ? null : { peer: id.peer, height: e.height, seq: id.seq };
}
function startScene(s, hs, layout) {
  const scene = emptyScene({ height: hs, sub: 0, k: 0 });
  const live = new Set(liveSet(s));
  const ranked = new Set(rankedSet(s));
  const newestFreeze = /* @__PURE__ */ new Map();
  const slowedUntil = /* @__PURE__ */ new Map();
  for (const e of Object.values(s.events)) {
    const w = writerOf(e);
    if (w === null) continue;
    if (e.kind === "freeze" || e.kind === "unfreeze") {
      const cur = newestFreeze.get(w.peer);
      if (cur === void 0 || w.height > cur.height || w.height === cur.height && w.seq > cur.seq) newestFreeze.set(w.peer, { height: w.height, seq: w.seq, e });
    }
    if (e.kind === "health" && e.reason_code === HOST_THROTTLED && e.height + SLOWED_HEIGHTS > hs) {
      slowedUntil.set(w.peer, Math.max(slowedUntil.get(w.peer) ?? 0, e.height + SLOWED_HEIGHTS));
    }
  }
  for (const peer of Object.keys(s.peers).sort()) {
    const rec = s.peers[peer];
    if (rec.status !== "active" && rec.status !== "absent") continue;
    const fz = newestFreeze.get(peer);
    const c = {
      place: { at: "home", spot: homeSpot(layout, peer) },
      pose: "idle",
      lastPublish: null,
      lastDesk: null,
      lastClaimOp: null,
      ghost: live.has(peer) && !ranked.has(peer),
      absent: rec.status === "absent",
      frozen: fz !== void 0 && fz.e.kind === "freeze" ? fz.e.reason_code : null,
      slowedUntil: slowedUntil.get(peer) ?? null,
      rules: rec.regionSpec !== s.teamRegionSpec,
      credit: rec.coauthor_optin !== false
    };
    scene.characters.set(peer, c);
  }
  const variants = /* @__PURE__ */ new Map();
  for (const key of Object.keys(s.seats).sort()) {
    if (s.seats[key].status !== "live") continue;
    const owner = ownerOfSeatKey(key);
    if (!scene.characters.has(owner)) continue;
    const variant = variants.get(owner) ?? 0;
    variants.set(owner, variant + 1);
    scene.pets.set(key, { place: { at: "behind", peer: owner }, pose: "idle", lastPublish: null, lastDesk: null, lastClaimOp: null, owner, variant, live: true, ssCode: null });
  }
  scene.badge = s.record_count >= BOARD_FULL ? "full" : s.record_count >= BOARD_NEAR_FULL ? "near_full" : "none";
  settlePlaces(scene, layout, null, null);
  return scene;
}

// src/viz/model/timeline.ts
var HOST_THROTTLED2 = "HOST_THROTTLED";
var BOARD_FULL_CODE = "BOARD_FULL";
function eventSeed(base, k) {
  return createHash4("sha256").update(`${base}:${k}`, "utf8").digest().readUInt32BE(0);
}
function actorOfCs(csId, writer) {
  const a = parseCsActor(csId);
  if (a === null) return null;
  return a.kind === "human" ? { peer: writer.peer } : { seat: `${writer.peer}/${writer.epoch}/${a.seat}` };
}
function actorState2(s, a) {
  if ("peer" in a) return s.characters.get(a.peer);
  const p = s.pets.get(a.seat);
  return p !== void 0 && p.live ? p : void 0;
}
function petsOf(s, peer, keep) {
  const out = [];
  for (const [seat, p] of s.pets) if (p.live && p.owner === peer && keep(seat)) out.push(seat);
  return out.sort();
}
var recOf = (s, peer) => Object.hasOwn(s.peers, peer) ? s.peers[peer] : void 0;
var rulesAfter = (c, peer) => {
  const r = recOf(c.frame.after, peer);
  return r !== void 0 && r.regionSpec !== c.frame.after.teamRegionSpec;
};
var joinRow = (c) => {
  const op = c.op;
  const w = c.writer;
  const peer = w.peer;
  const prev = c.rec(peer);
  if (prev === void 0 || prev.epoch !== w.epoch || prev.status !== "active") {
    c.home(peer);
    if (prev !== void 0 && prev.epoch !== w.epoch) {
      const retired = petsOf(c.scene(), peer, (seat) => !seat.startsWith(`${peer}/${w.epoch}/`));
      c.emit("join_epoch", { kind: "person_respawn", peer });
      for (const seat of retired) c.emit("join_epoch", { kind: "pet_poof", seat, owner: ownerOfSeatKey(seat) });
    } else {
      c.emit(prev === void 0 ? "join_new" : "join_back", { kind: "person_enter", peer });
    }
  }
  if (prev !== void 0 && prev.epoch === w.epoch && prev.plugin_version !== op.plugin_version) {
    c.emit("join_version", { kind: "person_badge", actor: { peer }, badge: "version", on: true, code: null });
  }
  const ch = c.scene().characters.get(peer);
  if (ch !== void 0) {
    const rules = rulesAfter(c, peer);
    if (ch.rules !== rules) c.emit("join_rules", { kind: "person_badge", actor: { peer }, badge: "rules", on: rules, code: null });
    const credit = op.coauthor_optin !== false;
    if (ch.credit !== credit) c.emit("join_credit", { kind: "person_badge", actor: { peer }, badge: "credit", on: credit, code: null });
  }
  c.setRec(peer, { epoch: w.epoch, status: "active", plugin_version: op.plugin_version });
};
var leaveRow = (c) => {
  const peer = c.writer.peer;
  const seats = petsOf(c.scene(), peer, () => true);
  c.emit("leave", { kind: "person_exit", peer });
  for (const seat of seats) c.emit("leave", { kind: "pet_poof", seat, owner: ownerOfSeatKey(seat) });
  const prev = c.rec(peer);
  if (prev !== void 0) c.setRec(peer, { ...prev, status: "left" });
};
var seatKey = (w, seatId) => `${w.peer}/${w.epoch}/${seatId}`;
var seatStartRow = (c) => {
  const seat = seatKey(c.writer, c.op.seat_id);
  c.emit("seat_start", { kind: "pet_spawn", seat, owner: ownerOfSeatKey(seat) });
};
var seatEndRow = (c) => {
  const seat = seatKey(c.writer, c.op.seat_id);
  c.emit("seat_end", { kind: "pet_poof", seat, owner: ownerOfSeatKey(seat) });
};
var eventRow = (c) => {
  const op = c.op;
  const peer = c.writer.peer;
  switch (op.kind) {
    case "freeze":
      c.emit("freeze", { kind: "person_freeze", peer, reasonCode: op.reason_code });
      return;
    case "unfreeze":
      c.emit("unfreeze", { kind: "person_thaw", peer });
      return;
    case "health":
      if (op.reason_code === HOST_THROTTLED2) c.emit("slowed", { kind: "person_slowed", peer, until: c.height + SLOWED_HEIGHTS });
      else if (op.reason_code === BOARD_FULL_CODE) {
        if (c.scene().badge !== "full") c.emit("board_full", { kind: "room_badge", level: "full" });
      } else c.emit("health_other", { kind: "person_badge", actor: { peer }, badge: "health", on: true, code: op.reason_code });
      return;
    case "nonretryable":
      c.emit("nonretryable", { kind: "person_bang", peer, bang: "host" });
      return;
    case "incident":
      c.unknown();
      return;
    case "breach":
      c.emit("event_breach", { kind: "conflict", conflict: "breach", source: "event", on: { peer }, desk: null, holdId: null, cid: op.cid, eventKind: "breach", line: null });
      return;
    default:
      c.emit("event_k", { kind: "conflict", conflict: "generic", source: "event", on: { peer }, desk: null, holdId: null, cid: op.cid, eventKind: op.kind, line: null });
  }
};
var saveRow = (c) => {
  c.emit("save", { kind: "save", peer: c.writer.peer, desks: c.takeSavedDesks() });
};
var OP_SCENE_ROWS = /* @__PURE__ */ new Map([
  ["join", joinRow],
  ["leave", leaveRow],
  ["caps", () => {
  }],
  ["seat_start", seatStartRow],
  ["seat_end", seatEndRow],
  ["event", eventRow],
  ["save", saveRow]
]);
var ordinaryCode = (c) => {
  const f = c.frame;
  const w = f.writer;
  if (w === null) {
    c.unknown();
    return;
  }
  const seatIds = /* @__PURE__ */ new Set();
  for (const v of f.code.seats) if (v !== "human" && validId("hex128", v)) seatIds.add(v);
  for (const t of f.cs) {
    const a = parseCsActor(t.csId);
    if (a !== null && a.kind === "seat") seatIds.add(a.seat);
  }
  const s = c.scene();
  const spawns = [...seatIds].map((id) => seatKey(w, id)).filter((seat) => s.pets.get(seat)?.live !== true).sort();
  for (const seat of spawns) c.emit("seat_footprint", { kind: "pet_spawn", seat, owner: ownerOfSeatKey(seat) });
  for (const t of f.cs) {
    const actor = actorOfCs(t.csId, w);
    if (actor === null) {
      c.unknown();
      continue;
    }
    const facts = { state: t.state, checks: t.checks, origin: t.origin };
    const paths = f.csPaths.get(t.csId);
    if (paths === void 0) {
      c.emit("publish_big", { kind: "publish", actor, target: BIG_TABLE, others: [], paths: [], n: t.paths, ...facts });
      c.published([BIG_TABLE]);
      continue;
    }
    const desks = [...paths].sort().map((p) => c.desk(p));
    const { target, others } = targetDesk(desks, c.layout(), actorState2(c.scene(), actor)?.lastDesk ?? null);
    c.emit("publish_cs", { kind: "publish", actor, target, others, paths: [...paths], n: t.paths, ...facts });
    c.published([target, ...others]);
  }
  if (f.cs.length === 0) {
    c.emit("publish_nocs", { kind: "publish", actor: { peer: w.peer }, target: BIG_TABLE, others: [], paths: [], n: 0, state: "closed", checks: "skipped", origin: "human" });
    c.published([BIG_TABLE]);
  }
};
var baseMoveCode = (c) => {
  if (!c.frame.ops.some((o) => o.verdict === "effective" && o.type === "save")) c.emit("base_move", { kind: "room_sign", sign: "branch_moved" });
};
var CODE_SCENE_ROWS = /* @__PURE__ */ new Map([
  ["ordinary", ordinaryCode],
  ["base_move", baseMoveCode]
]);
var isBoardFullEvent = (o) => {
  if (o.verdict !== "effective" || o.type !== "event" || o.op === null || typeof o.op !== "object" || Array.isArray(o.op)) return false;
  return o.op["kind"] === "health" && o.op["reason_code"] === BOARD_FULL_CODE;
};
var boardLevelRow = (c) => {
  const rc = c.frame.after.record_count;
  const level = c.scene().badge;
  const next = rc >= BOARD_FULL || level === "full" && c.frame.ops.some(isBoardFullEvent) ? "full" : rc >= BOARD_NEAR_FULL ? "near_full" : "none";
  if (next !== level) c.emit("board_full", { kind: "room_badge", level: next });
};
var DERIVED_ROOM_ROWS = [boardLevelRow];
var liveFoldedSeat = (c, seat) => Object.hasOwn(c.frame.after.seats, seat) && c.frame.after.seats[seat].status === "live";
var ghostRow = (c, a) => {
  if (!("peer" in a) || !c.liveAfter.has(a.peer) || !c.rankedBefore.has(a.peer) || c.rankedAfter.has(a.peer)) return;
  const peer = a.peer;
  c.emit("ghost", { kind: "person_ghost", peer });
  for (const seat of petsOf(c.scene(), peer, (k) => !liveFoldedSeat(c, k))) c.emit("ghost", { kind: "pet_poof", seat, owner: ownerOfSeatKey(seat) });
};
var unghostRow = (c, a) => {
  if ("peer" in a && c.rankedAfter.has(a.peer) && c.liveBefore.has(a.peer) && !c.rankedBefore.has(a.peer)) c.emit("ghost", { kind: "person_unghost", peer: a.peer });
};
var rulesRow = (c, a) => {
  if (!("peer" in a)) return;
  const ch = c.scene().characters.get(a.peer);
  const rules = rulesAfter(c, a.peer);
  if (ch !== void 0 && ch.rules !== rules) c.emit("rules_change", { kind: "person_badge", actor: { peer: a.peer }, badge: "rules", on: rules, code: null });
};
var relaxedRow = (c, a) => {
  const last = actorState2(c.scene(), a)?.lastPublish ?? null;
  if (last !== null && last.height + RELAX_HEIGHTS === c.height) c.emit("relaxed", { kind: "pose_relaxed", actor: "peer" in a ? { peer: a.peer } : { seat: a.seat } });
};
var DERIVED_ACTOR_ROWS = [ghostRow, unghostRow, rulesRow, relaxedRow];
function actorsOf(s) {
  const keys = [];
  for (const peer of s.characters.keys()) keys.push([peer, { peer }]);
  for (const [seat, p] of s.pets) if (p.live) keys.push([seat, { seat }]);
  return keys.sort((x, y) => x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0).map(([, a]) => a);
}
var posOf2 = (p) => ({ height: p.height, sub: p.sub, k: p.k });
function firstAbove2(events, h) {
  let lo = 0, hi = events.length;
  while (lo < hi) {
    const mid = lo + hi >>> 1;
    if (events[mid].height > h) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}
function carryOf(t) {
  const last = t.segments.at(-1);
  if (last === void 0) throw new RangeError("TimelineBuilder.resume: a timeline has at least one segment");
  const events = t.segments.length === 1 ? t.events : t.events.slice(firstAbove2(t.events, last.hs));
  const tail = events.at(-1);
  const at = tail !== void 0 && tail.height === t.h1 ? posOf2(tail) : { height: t.h1, sub: 0, k: 0 };
  const scene = reduceScene({ segments: [last], events, layout: t.layout }, at);
  const saved = /* @__PURE__ */ new Set();
  for (const e of events) {
    if (e.kind === "save") saved.clear();
    else if (e.kind === "publish") for (const d of [e.target, ...e.others]) saved.add(d);
  }
  return { scene, savedDesks: [...saved].sort((a, b) => a - b) };
}
var FrameCtx = class {
  frame;
  height;
  writer;
  events = [];
  cards = [];
  unknownCount = 0;
  liveBefore = /* @__PURE__ */ new Set();
  rankedBefore = /* @__PURE__ */ new Set();
  liveAfter = /* @__PURE__ */ new Set();
  rankedAfter = /* @__PURE__ */ new Set();
  b;
  sub = SUB_ROOM;
  k = 0;
  base = "";
  recs = /* @__PURE__ */ new Map();
  constructor(b, frame) {
    this.b = b;
    this.frame = frame;
    this.height = frame.height;
    this.writer = frame.writer;
  }
  /** Later emits go to sub with k from 0, seeded from base. */
  at(sub, base) {
    this.sub = sub;
    this.k = 0;
    this.base = base;
  }
  scene() {
    return this.b.scene();
  }
  layout() {
    return this.b.layout();
  }
  home(peer) {
    this.b.home(peer);
  }
  desk(path2) {
    return this.b.desk(path2, this.height);
  }
  rec(peer) {
    return this.recs.has(peer) ? this.recs.get(peer) : recOf(this.frame.before, peer);
  }
  setRec(peer, rec) {
    this.recs.set(peer, { epoch: rec.epoch, status: rec.status, plugin_version: rec.plugin_version });
  }
  published(desks) {
    this.b.published(desks);
  }
  takeSavedDesks() {
    return this.b.takeSavedDesks();
  }
  unknown() {
    this.unknownCount++;
  }
  emit(row, body) {
    const k = this.k++;
    const e = { ...body, height: this.height, sub: this.sub, k, seed: eventSeed(this.base, k) };
    this.b.apply(e);
    this.events.push(e);
    const card = cardFor(e, row);
    if (card !== null) this.cards.push(card);
  }
  /** The op-row view of one effective op line. */
  forOp(line, op, writer) {
    return {
      frame: this.frame,
      height: this.height,
      line,
      op,
      writer,
      scene: () => this.scene(),
      layout: () => this.layout(),
      home: (p) => this.home(p),
      desk: (p) => this.desk(p),
      rec: (p) => this.rec(p),
      setRec: (p, r) => this.setRec(p, r),
      published: (d) => this.published(d),
      takeSavedDesks: () => this.takeSavedDesks(),
      emit: (row, e) => this.emit(row, e),
      unknown: () => this.unknown()
    };
  }
};
var TimelineBuilder = class _TimelineBuilder {
  lb;
  cached = null;
  reducer;
  saved;
  h0;
  last;
  segments;
  events;
  cards;
  port;
  constructor(o) {
    this.lb = o.lb;
    this.h0 = o.h0;
    this.last = o.h1;
    this.segments = o.segments;
    this.events = o.events;
    this.cards = o.cards;
    this.saved = new Set(o.carry.savedDesks);
    const layoutNow = () => this.cached ??= this.lb.layout();
    this.reducer = new SceneReducer(o.carry.scene, layoutNow);
    this.port = {
      // The reducer's own scene, read only (RowContext.scene): push() replaces it and never changes it, so no copy is needed
      // (viz-hosted-perf: the copy per emit was most of the fold's CPU).
      scene: () => this.reducer.peek(),
      layout: layoutNow,
      apply: (e) => this.reducer.push(e),
      home: (peer) => {
        if (layoutNow().homeOrder.includes(peer)) return;
        this.lb.home(peer);
        this.cached = null;
      },
      desk: (path2, h) => {
        if (!this.lb.has(path2)) this.cached = null;
        return this.lb.desk(path2, h);
      },
      published: (desks) => {
        for (const d of desks) this.saved.add(d);
      },
      takeSavedDesks: () => {
        const out = [...this.saved].sort((a, b) => a - b);
        this.saved.clear();
        return out;
      }
    };
  }
  /** A new segment at hs = h0 from `start`: the start peers (sorted; every PeerRec, so "load earlier" reveals none) join
   *  homeOrder, then startScene. Frames run from h0 + 1, or from 0 when h0 = 0 (start = initialFoldState). */
  static open(h0, start, layout = emptyLayout()) {
    const lb = new LayoutBuilder(layout);
    for (const peer of Object.keys(start.peers).sort()) lb.home(peer);
    const scene = startScene(start, h0, lb.layout());
    return new _TimelineBuilder({ lb, h0, h1: h0 === 0 ? -1 : h0, segments: [{ hs: h0, start: scene }], events: [], cards: [], carry: { scene, savedDesks: [] } });
  }
  /** Append-only continuation of t (carry recomputed from t's last segment). */
  static resume(t) {
    return new _TimelineBuilder({ lb: new LayoutBuilder(t.layout), h0: t.h0, h1: t.h1, segments: [...t.segments], events: [...t.events], cards: [...t.cards], carry: carryOf(t) });
  }
  /** Re-fold of a range the store dropped: from a kept checkpoint's carry, on a frozen copy of the head layout (a frame that
   *  needs a new desk or home spot throws LayoutFrozenError). frozen = false (Plan 8a Task 8, the room store's live head): an
   *  append-only continuation from the head carry on an unfrozen copy of the current layout — its new desks and home spots
   *  come after every existing one, so the store keeps no long-lived builder (VIZ-41) and desks "load earlier" appended stay
   *  where they are (VIZ-16). The carry is not changed. */
  static replay(carry, layout, frozen = true) {
    const lb = new LayoutBuilder(layout);
    if (frozen) lb.freeze();
    const h = carry.scene.at.height;
    return new _TimelineBuilder({ lb, h0: h, h1: h, segments: [{ hs: h, start: structuredClone(carry.scene) }], events: [], cards: [], carry });
  }
  /** Steps 1–3 of §3.3.5 for one frame; f.height must be h1 + 1. */
  push(f) {
    if (f.height !== this.last + 1) throw new RangeError(`TimelineBuilder.push: a frame at height ${f.height} does not follow height ${this.last}`);
    const c = new FrameCtx(this.port, f);
    const h = f.height;
    const by = `${h}:${f.writer?.peer ?? "-"}:`;
    if (h === 0) {
      c.at(SUB_ROOM, `${by}${SUB_ROOM}`);
      c.emit("genesis", { kind: "room_open" });
    }
    if (f.malformed) c.unknown();
    for (const o of f.ops) {
      const row = o.verdict === "effective" && o.op !== null && f.writer !== null ? OP_SCENE_ROWS.get(o.type) : void 0;
      if (row === void 0) {
        c.unknown();
        continue;
      }
      const op = o.op;
      c.at(1 + o.line, op.id);
      row(c.forOp(o.line, op, f.writer));
    }
    if (h > 0 && f.code.changed) {
      c.at(SUB_CODE, `${by}${SUB_CODE}`);
      const row = f.code.shape === null ? void 0 : CODE_SCENE_ROWS.get(f.code.shape);
      if (row === void 0) c.unknown();
      else row(c);
    }
    c.at(SUB_DERIVED, `${by}${SUB_DERIVED}`);
    c.liveBefore = new Set(liveSet(f.before));
    c.rankedBefore = new Set(rankedSet(f.before));
    c.liveAfter = new Set(liveSet(f.after));
    c.rankedAfter = new Set(rankedSet(f.after));
    for (const row of DERIVED_ROOM_ROWS) row(c);
    for (const a of actorsOf(c.scene())) for (const row of DERIVED_ACTOR_ROWS) row(c, a);
    this.last = h;
    this.events.push(...c.events);
    this.cards.push(...c.cards);
    return { events: c.events, cards: c.cards, layout: this.lb.takeDelta(), unknown: c.unknownCount };
  }
  /** The scene at the segment's last position (the last event of h1, or (h1, 0, 0) with an empty beat when h1 has none) and
   *  the desks published since the segment's last save: copies. */
  carry() {
    const s = this.reducer.scene();
    if (s.at.height < this.last) {
      s.at = { height: this.last, sub: 0, k: 0 };
      s.beat = [];
    }
    return { scene: s, savedDesks: [...this.saved].sort((a, b) => a - b) };
  }
  h1() {
    return this.last;
  }
  /** A snapshot of the whole timeline (a resumed one included): new arrays and layout; events, cards and start scenes shared. */
  timeline() {
    const layout = this.lb.layout();
    return { h0: this.h0, h1: this.last, segments: [...this.segments], events: [...this.events], layout, looks: lookTable(layout.homeOrder), cards: [...this.cards] };
  }
};

// src/viz/source/status.ts
import { join } from "node:path";
var STATUS_MAX_BYTES = 1048576;
var PEER_MAX_BYTES = 4096;
var HEX1282 = /^[0-9a-f]{32}$/;
var REPLACE_ERRORS = /* @__PURE__ */ new Set(["EPERM", "EACCES", "EBUSY", "ENOENT"]);
function codeOf(e) {
  return typeof e === "object" && e !== null ? e.code : void 0;
}
var isStr2 = (v) => typeof v === "string";
var isCount = (v) => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
var isMs = (v) => typeof v === "number" && Number.isFinite(v) && v >= 0;
var isObj3 = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
function parseStatus(buf) {
  let v;
  try {
    v = JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(buf));
  } catch {
    return null;
  }
  if (!isObj3(v) || v["v"] !== 1) return null;
  const { state, freeze_reasons: fr, publish_pause: pp, branch, peer_id: peer, plugin_version: pv, heartbeat_mono_ms: hb, loop_period_ms: lp, last_fetch_age_ms: lf, pending } = v;
  if (!isStr2(state) || !Array.isArray(fr) || !fr.every(isStr2) || !(pp === null || isStr2(pp)) || !isStr2(branch) || !isStr2(peer) || !isStr2(pv)) return null;
  if (!isMs(hb) || !isMs(lp) || lp === 0 || !(lf === null || isMs(lf)) || !isObj3(pending)) return null;
  const { cs_ready: ready, holds_active: holds, incoming } = pending;
  if (!isCount(ready) || !isCount(holds) || !isCount(incoming)) return null;
  return {
    state,
    freeze_reasons: [...fr],
    publish_pause: pp,
    branch,
    peer_id: peer,
    plugin_version: pv,
    heartbeat_mono_ms: hb,
    loop_period_ms: lp,
    last_fetch_age_ms: lf,
    pending: { cs_ready: ready, holds_active: holds, incoming }
  };
}
async function readStatus(gitdir, prev, deps) {
  const p = join(gitdir, "cowork", "status.json");
  const kept = prev?.fields ?? null;
  const racing = () => prev ?? { present: true, unreadable: false, mtimeNs: null, fields: null };
  let st;
  try {
    st = await deps.fs.lstat(p);
  } catch (e) {
    if (REPLACE_ERRORS.has(codeOf(e) ?? "")) return racing();
    throw e;
  }
  if (st === null) return { present: false, unreadable: false, mtimeNs: null, fields: kept };
  if (prev !== null && prev.present && prev.mtimeNs !== null && prev.mtimeNs === st.mtimeNs) return prev;
  let r;
  try {
    r = await deps.reader.read(p, STATUS_MAX_BYTES);
  } catch (e) {
    if (REPLACE_ERRORS.has(codeOf(e) ?? "")) return racing();
    throw e;
  }
  if (r === null) return racing();
  const fields = typeof r === "string" ? null : parseStatus(r);
  if (fields === null) return { present: true, unreadable: true, mtimeNs: st.mtimeNs, fields: kept };
  return { present: true, unreadable: false, mtimeNs: st.mtimeNs, fields };
}
async function readPeerFile(gitdir, reader) {
  let r;
  try {
    r = await reader.read(join(gitdir, "cowork", "peer"), PEER_MAX_BYTES);
  } catch {
    return null;
  }
  if (r === null || typeof r === "string") return null;
  let text;
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(r).trim();
  } catch {
    return null;
  }
  return HEX1282.test(text) ? text : null;
}
function youOf(peerFile, s) {
  if (peerFile !== null) return peerFile;
  const id = s?.fields?.peer_id;
  return id !== void 0 && HEX1282.test(id) ? id : null;
}
function overlayOf(s, nowMachineMono, viewerVersion, you) {
  const f = s.fields;
  const stale = f !== null && (nowMachineMono - f.heartbeat_mono_ms > 3 * f.loop_period_ms || f.heartbeat_mono_ms > nowMachineMono + f.loop_period_ms);
  const down = !s.present || f !== null && (f.state === "down" || stale);
  const offlineMin = f !== null && f.state === "offline" && f.last_fetch_age_ms !== null ? Math.floor((f.last_fetch_age_ms + Math.max(0, nowMachineMono - f.heartbeat_mono_ms)) / 6e4) : null;
  return {
    state: f?.state ?? (s.present ? "?" : "down"),
    freezeReasons: f === null ? [] : [...f.freeze_reasons],
    publishPause: f?.publish_pause ?? null,
    down,
    unreadable: s.present && s.unreadable,
    offlineMin,
    holds: f?.pending.holds_active ?? 0,
    incoming: f?.pending.incoming ?? 0,
    ready: f?.pending.cs_ready ?? 0,
    you,
    versionSkew: f !== null && f.plugin_version !== viewerVersion
  };
}

// src/viz/server/store.ts
var RETAIN_HEIGHTS = 2048;
var PAGE_HEIGHTS = 256;
var SNAPSHOT_AFTER = 64;
var LAST_CARDS = 200;
var WINDOW_BELOW = 1023;
var BADGE_ORDER = ["UI_VIZ_VERSION_SKEW", "UI_VIZ_NEWER_PROTOCOL", "UI_VIZ_CHECKPOINT_MISMATCH", "UI_VIZ_INCIDENT_FROZEN", "UI_VIZ_NO_BOARD"];
var NOT_READ = { present: true, unreadable: false, mtimeNs: null, fields: null };
function glyphOf(e) {
  switch (e.kind) {
    case "publish":
      return "publish";
    case "conflict":
      return "conflict";
    case "request_open":
      return "request";
    case "save":
      return "save";
    case "person_enter":
    case "person_respawn":
    case "person_exit":
      return "door";
    case "person_freeze":
      return "freeze";
    default:
      return null;
  }
}
function ticksOf(events) {
  const out = [];
  for (const e of events) {
    const glyph = glyphOf(e);
    if (glyph !== null) out.push({ h: e.height, glyph });
  }
  return out;
}
function firstAbove3(list, h, heightOf) {
  let lo = 0, hi = list.length;
  while (lo < hi) {
    const mid = lo + hi >>> 1;
    if (heightOf(list[mid]) > h) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}
var eventHeight = (e) => e.height;
var cardHeight = (c) => c.at.height;
var between = (list, lo, hi, heightOf) => list.slice(firstAbove3(list, lo, heightOf), firstAbove3(list, hi, heightOf));
function layoutDelta(a, b) {
  if (b.version === a.version) return null;
  return {
    fromVersion: a.version,
    version: b.version,
    zones: b.zones.filter((z, i) => i >= a.zones.length || z.cells.length !== a.zones[i].cells.length).map((z) => ({ index: z.index, key: z.key, cells: [...z.cells] })),
    desks: b.desks.slice(a.desks.length),
    homeOrder: b.homeOrder.slice(a.homeOrder.length)
  };
}
function sceneAtEnd(start, events, layout, h) {
  const r = new SceneReducer(start, () => layout);
  for (const e of events) {
    if (e.height > h) break;
    r.push(e);
  }
  const s = r.scene();
  if (s.at.height < h) {
    s.at = { height: h, sub: 0, k: 0 };
    s.beat = [];
  }
  return s;
}
function peerInfos(s) {
  const out = /* @__PURE__ */ new Map();
  for (const peer of Object.keys(s.peers).sort()) {
    const r = s.peers[peer];
    out.set(peer, { display: r.display, pluginVersion: r.plugin_version, status: r.status });
  }
  return out;
}
function petInfos(s) {
  const out = /* @__PURE__ */ new Map();
  for (const seat of [...s.pets.keys()].sort()) {
    const p = s.pets.get(seat);
    out.set(seat, { owner: p.owner, live: p.live, ssCode: p.ssCode, variant: p.variant });
  }
  return out;
}
function changedOnly(before, after) {
  const out = /* @__PURE__ */ new Map();
  for (const [k, v] of after) {
    const was = before.get(k);
    if (was === void 0 || JSON.stringify(was) !== JSON.stringify(v)) out.set(k, v);
  }
  return out;
}
async function foldRun(b, frames, keep, each) {
  const run = { events: [], cards: [], unknown: 0, points: [], protoMismatch: false, mismatch: false, last: null };
  try {
    for await (const f of frames) {
      const o = b.push(f);
      for (const e of o.events) run.events.push(e);
      for (const c of o.cards) run.cards.push(c);
      run.unknown += o.unknown;
      if (f.protoMismatch) run.protoMismatch = true;
      if (f.checkpoint === "mismatch") run.mismatch = true;
      if (f.height % CHECKPOINT_EVERY === 0 && keep(f.height)) run.points.push({ h: f.height, state: f.after, carry: b.carry() });
      run.last = f;
      each?.(f);
    }
    return { run, error: null };
  } catch (e) {
    return { run, error: e };
  }
}
var RoomStore = class {
  ready;
  spec;
  source;
  deps;
  markReady = () => {
  };
  started = null;
  queue = Promise.resolve();
  win = null;
  /** The room's badges, one set (Task 20 adds UI_VIZ_CLAIMS_PENDING to it): VERSION_SKEW from the overlay, NEWER_PROTOCOL and
   *  CHECKPOINT_MISMATCH latched by any frame of the window (a rebuild clears them), INCIDENT_FROZEN, NO_BOARD. */
  badges = /* @__PURE__ */ new Set();
  gone = false;
  frozen = false;
  /** The last parsed heartbeat when the room froze: a rebuild needs a newer one (VIZ-14). */
  freezeHeartbeat = Number.NEGATIVE_INFINITY;
  /** A tip the last fold did not reach (a missing object, R-V19): folded towards again next tick without waiting for changed(). */
  pending = null;
  /** The last window build failed after the tip resolved: built again next tick. */
  retryBuild = false;
  status = null;
  peerFile = null;
  overlay = null;
  overlayKey = "";
  /** The room header (badges, gone, unknown) as last reported; a tick reports 'state' when it differs. */
  reported = "";
  constructor(spec, source, deps) {
    this.spec = spec;
    this.source = source;
    this.deps = deps;
    this.ready = new Promise((resolve) => {
      this.markReady = resolve;
    });
  }
  /** The first window (VIZ-09): never rejects — a missing board, a git failure or an incident state leave an empty room with its
   *  badge, and `ready` resolves either way. Idempotent. */
  init() {
    this.started ??= this.exclusive(() => this.initNow()).then(() => this.markReady(), () => this.markReady());
    return this.started;
  }
  async tick() {
    await this.init();
    return this.exclusive(() => this.tickNow());
  }
  async page(from, to) {
    await this.init();
    return this.exclusive(() => this.pageNow(from, to));
  }
  async earlier() {
    await this.init();
    return this.exclusive(async () => {
      const w = this.win;
      if (w === null) return null;
      const x = await this.extend(w);
      if (x === null) return null;
      const f = firstHeight(w.h0);
      const p = await this.servePage(w, f, f + PAGE_HEIGHTS - 1, x.fresh);
      return p === null ? null : { ...p, layout: x.layout };
    });
  }
  snapshot() {
    const w = this.win;
    const common = { spec: this.spec, gone: this.gone, badges: this.badgeList(), overlay: this.overlay };
    if (w === null) {
      return {
        ...common,
        window: { h0: 0, h1: 0 },
        unknown: 0,
        layout: emptyLayout(),
        looks: /* @__PURE__ */ new Map(),
        peers: /* @__PURE__ */ new Map(),
        pets: /* @__PURE__ */ new Map(),
        scene: emptyScene({ height: 0, sub: 0, k: 0 }),
        cards: [],
        ticks: []
      };
    }
    return {
      ...common,
      window: { h0: w.h0, h1: w.h1 },
      unknown: w.unknown,
      layout: w.layout,
      looks: lookTable(w.layout.homeOrder),
      peers: peerInfos(w.head.state),
      pets: petInfos(w.head.carry.scene),
      scene: w.head.carry.scene,
      cards: this.lastCards(w),
      ticks: [...w.ticks]
    };
  }
  // ---- the operations, one at a time ------------------------------------------------------------------------------------
  exclusive(fn) {
    const next = this.queue.then(fn, fn);
    this.queue = next.then(() => void 0, () => void 0);
    return next;
  }
  async initNow() {
    const gitDir = this.spec.gitDir;
    if (gitDir !== null) this.peerFile = await readPeerFile(gitDir, this.deps.reader);
    await this.refreshLocal();
    if (this.status?.fields?.state === "incident") this.freeze();
    else await this.build(emptyLayout());
    this.reported = this.header();
  }
  /** One poll step (12 §3.9.2): the local status, then the board — unless the room is gone or frozen. */
  async tickNow() {
    const overlay = await this.refreshLocal();
    let delta = null;
    let rebuilt = false;
    if (!this.gone && await this.gitDirGone()) this.gone = true;
    if (!this.gone) {
      if (this.frozen) {
        if (this.thawed()) rebuilt = await this.build(this.win?.layout ?? emptyLayout());
      } else if (this.status?.fields?.state === "incident") {
        this.freeze();
      } else if (this.win === null) {
        if (this.retryBuild || await this.changed()) rebuilt = await this.build(emptyLayout());
      } else {
        delta = await this.follow(this.win);
      }
    }
    const header = this.header();
    const change = rebuilt ? "rebuilt" : header !== this.reported ? "state" : null;
    this.reported = header;
    return { delta, overlay, change };
  }
  /** The window for the current tip on `layout` (R-V21: a rebuild keeps the desks), swapped in whole on success. */
  async build(layout) {
    try {
      const tip = await this.source.tip();
      this.retryBuild = false;
      if (tip === null) {
        this.badges.add("UI_VIZ_NO_BOARD");
        return false;
      }
      const { w, run } = await this.window(tip, layout);
      this.win = w;
      this.frozen = false;
      this.pending = null;
      for (const b of ["UI_VIZ_INCIDENT_FROZEN", "UI_VIZ_NO_BOARD", "UI_VIZ_NEWER_PROTOCOL", "UI_VIZ_CHECKPOINT_MISMATCH"]) this.badges.delete(b);
      this.latch(run);
      return true;
    } catch (e) {
      this.noBoard(e);
      this.retryBuild = true;
      return false;
    }
  }
  /** VIZ-09: h0 = 256 · ⌊max(0, t − 1,023) / 256⌋; from initialFoldState at 0 (frames from 0), else from the checkpoint at h0. */
  async window(tip, layout) {
    const h0 = CHECKPOINT_EVERY * Math.floor(Math.max(0, tip.height - WINDOW_BELOW) / CHECKPOINT_EVERY);
    const start = await this.source.startAt(h0, tip.height);
    const b = TimelineBuilder.open(h0, start, layout);
    const startCarry = b.carry();
    const { run, error } = await foldRun(b, this.source.frames(start, h0 === 0 ? 0 : h0 + 1, tip.height, this.self()), () => true);
    if (error !== null) throw error;
    if ((run.last?.height ?? start.height) !== tip.height) throw new RangeError(`RoomStore: the window of a tip at ${tip.height} ended at ${run.last?.height ?? start.height}`);
    const w = {
      h0,
      h1: tip.height,
      layout: b.timeline().layout,
      points: [{ h: start.height, state: start, carry: startCarry }, ...run.points],
      lo: start.height,
      events: run.events,
      cards: run.cards,
      ticks: ticksOf(run.events),
      anchors: /* @__PURE__ */ new Map(),
      unknown: run.unknown,
      head: { state: run.last?.after ?? start, carry: b.carry(), tip }
    };
    retain(w);
    return { w, run };
  }
  /** NEWER_PROTOCOL and CHECKPOINT_MISMATCH from a run's frames (12 §3.3.3 "Version coupling", "Checkpoints"): display only. */
  latch(run) {
    if (run.protoMismatch) this.badges.add("UI_VIZ_NEWER_PROTOCOL");
    if (run.mismatch) this.badges.add("UI_VIZ_CHECKPOINT_MISMATCH");
  }
  /** changed() → advance() (R-V31) → fold a fast-forward; a pending tip is folded towards without waiting for changed(). */
  async follow(w) {
    try {
      let target;
      if (await this.changed()) {
        const a = await this.source.advance(w.head.tip);
        if (a.kind === "none") {
          this.pending = null;
          this.badges.delete("UI_VIZ_NO_BOARD");
          return null;
        }
        if (a.kind === "gone") {
          this.pending = null;
          this.badges.add("UI_VIZ_NO_BOARD");
          return null;
        }
        if (a.kind === "rewrite") {
          this.freeze();
          return null;
        }
        target = a.to;
      } else if (this.pending !== null) {
        target = this.pending;
      } else {
        return null;
      }
      return await this.fastForward(w, target);
    } catch (e) {
      this.noBoard(e);
      return null;
    }
  }
  /** Folds h1 + 1 … target onto the head (every height folded here gets its seen anchor, R-V28); what folded before a failure is
   *  kept, the rest stays pending (R-V19). > SNAPSHOT_AFTER heights → one snapshot delta. */
  async fastForward(w, target) {
    const layout0 = w.layout, peers0 = peerInfos(w.head.state), pets0 = petInfos(w.head.carry.scene), h1 = w.h1;
    const b = TimelineBuilder.replay(w.head.carry, w.layout, false);
    const anchors = [];
    const { run, error } = await foldRun(
      b,
      this.source.frames(w.head.state, w.h1 + 1, target.height, this.self()),
      () => true,
      (f) => anchors.push([f.height, this.deps.clock.monoMs()])
    );
    const last = run.last;
    if (last !== null) {
      w.h1 = last.height;
      w.layout = b.timeline().layout;
      w.head = { state: last.after, carry: b.carry(), tip: last.height === target.height ? target : { height: last.height, key: last.oid } };
      w.events = w.events.concat(run.events);
      w.cards = w.cards.concat(run.cards);
      w.ticks = w.ticks.concat(ticksOf(run.events));
      w.points = w.points.concat(run.points);
      for (const [h, at] of anchors) w.anchors.set(h, at);
      w.unknown += run.unknown;
      this.latch(run);
      retain(w);
    }
    if (error !== null) {
      this.pending = target;
      this.noBoard(error);
    } else {
      this.pending = null;
      this.badges.delete("UI_VIZ_NO_BOARD");
    }
    if (last === null) return null;
    const base = {
      roomId: this.spec.id,
      window: { h0: w.h0, h1: w.h1 },
      layout: layoutDelta(layout0, w.layout),
      peers: changedOnly(peers0, peerInfos(w.head.state)),
      pets: changedOnly(pets0, petInfos(w.head.carry.scene))
    };
    if (w.h1 - h1 > SNAPSHOT_AFTER) return { ...base, kind: "snapshot", events: [], cards: this.lastCards(w), ticks: ticksOf(run.events), scene: w.head.carry.scene };
    return { ...base, kind: "timeline", events: run.events, cards: run.cards.map((c) => this.model(w, c)), ticks: ticksOf(run.events), scene: null };
  }
  /** "Load earlier" (R-V29): one segment of 256 below h0 on the current layout, its new desks as one layout delta; no anchor. */
  async extend(w) {
    if (w.h0 === 0 || this.frozen) return null;
    const hs = w.h0, h0 = hs - PAGE_HEIGHTS;
    try {
      const start = await this.source.startAt(h0);
      const b = TimelineBuilder.open(h0, start, w.layout);
      const startCarry = b.carry();
      const { run, error } = await foldRun(b, this.source.frames(start, h0 === 0 ? 0 : h0 + 1, hs, this.self()), (h) => h < hs);
      if (error !== null) throw error;
      if (run.last?.height !== hs) throw new RangeError(`RoomStore: the segment below ${hs} ended at ${run.last?.height ?? start.height}`);
      const layout = b.timeline().layout;
      const delta = layoutDelta(w.layout, layout);
      w.h0 = h0;
      w.layout = layout;
      w.points = [{ h: start.height, state: start, carry: startCarry }, ...run.points, ...w.points];
      w.ticks = ticksOf(run.events).concat(w.ticks);
      w.unknown += run.unknown;
      this.latch(run);
      const lo = retainedFrom(w);
      if (lo < w.lo) {
        w.events = between(run.events, lo, hs, eventHeight).concat(w.events);
        w.cards = between(run.cards, lo, hs, cardHeight).concat(w.cards);
        w.lo = lo;
      }
      return { fresh: { c0: start.height, end: hs, events: run.events, cards: run.cards }, layout: delta };
    } catch (e) {
      this.log(() => this.deps.log.error("UI_VIZ_NO_BOARD", e));
      return null;
    }
  }
  /** 12 §3.10.5: a `from` below the window's first height (h0 + 1; height h0 belongs to the segment below) extends the window by one
   *  segment and answers its page from max(from, its first height) (R-V29; a `to` below that reads as the segment's page); otherwise
   *  the page as asked. */
  async pageNow(from, to) {
    const w = this.win;
    if (w === null || !Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from < 0 || to < 0) return null;
    if (from >= firstHeight(w.h0)) return this.servePage(w, from, to, null);
    const x = await this.extend(w);
    if (x === null) return null;
    const f = Math.max(from, firstHeight(w.h0));
    const p = await this.servePage(w, f, to < f ? f + PAGE_HEIGHTS - 1 : to, x.fresh);
    return p === null ? null : { ...p, layout: x.layout };
  }
  /**
   * The page [from, to] of the window (from at or above its first height), to clipped at h1, at 256 heights and at the next segment
   * start — every checkpoint height, so a page holds heights of one segment (hs, hs + 256] only (glossary "segment"). Its scene: the
   * segment's start scene when from is the segment's first height (hs + 1, or 0 for the genesis segment), else the scene at the last
   * position of from − 1 (12 §3.10.6). Served from memory when every event it needs is kept, else re-folded from the kept point c at
   * or below from − 1: the frames c + 1 … to, at most 256 folds and at most 255 before from (VIZ-26), on a frozen copy of the head
   * layout, with the stored seen anchors (R-V28). Never while frozen.
   */
  async servePage(w, from, to, fresh) {
    if (from < firstHeight(w.h0) || from > w.h1 || to < from) return null;
    const next = from === 0 ? PAGE_HEIGHTS : PAGE_HEIGHTS * Math.ceil(from / PAGE_HEIGHTS);
    to = Math.min(to, w.h1, from + PAGE_HEIGHTS - 1, next);
    const c = pointFor(w, from);
    let events;
    let cards;
    if (fresh !== null && c.h >= fresh.c0 && to <= fresh.end) {
      events = between(fresh.events, c.h, to, eventHeight);
      cards = between(fresh.cards, c.h, to, cardHeight);
    } else if (c.h >= w.lo) {
      events = between(w.events, c.h, to, eventHeight);
      cards = between(w.cards, c.h, to, cardHeight);
    } else {
      if (this.frozen) return null;
      const b = c.h < 0 ? TimelineBuilder.open(0, c.state, w.layout) : TimelineBuilder.replay(c.carry, w.layout);
      const { run, error } = await foldRun(b, this.source.frames(c.state, c.h + 1, to, this.self()), () => false);
      if (error !== null) {
        this.log(() => this.deps.log.error("UI_VIZ_NO_BOARD", error));
        return null;
      }
      events = run.events;
      cards = run.cards;
    }
    const scene = sceneAtEnd(c.carry.scene, events, w.layout, from - 1);
    return {
      roomId: this.spec.id,
      from,
      to,
      scene,
      events: events.slice(firstAbove3(events, from - 1, eventHeight)),
      cards: cards.slice(firstAbove3(cards, from - 1, cardHeight)).map((k) => this.model(w, k)),
      layout: null
    };
  }
  // ---- local status, badges, freezing ----------------------------------------------------------------------------------
  /** status.json on mtime change (12 §3.3.6) and the overlay; the overlay when it differs from the last one, else null. Demo rooms
   *  read nothing and have none. */
  async refreshLocal() {
    const gitDir = this.spec.gitDir;
    if (gitDir === null) return null;
    try {
      this.status = await readStatus(gitDir, this.status, this.deps);
    } catch (e) {
      this.log(() => this.deps.log.error("UI_VIZ_STATUS_UNREADABLE", e));
    }
    let o = overlayOf(this.status ?? NOT_READ, this.deps.machineMonoMs(), this.deps.viewerVersion, youOf(this.peerFile, this.status));
    const kept = this.overlay?.state;
    if (!STATUS_STATES.has(o.state) && kept !== void 0 && STATUS_STATES.has(kept)) o = { ...o, state: kept };
    if (o.versionSkew) this.badges.add("UI_VIZ_VERSION_SKEW");
    else this.badges.delete("UI_VIZ_VERSION_SKEW");
    const key = JSON.stringify(o);
    if (key === this.overlayKey) return null;
    this.overlay = o;
    this.overlayKey = key;
    return o;
  }
  /** The source's change trigger (no git while the stat pairs are unchanged); a failure counts as a change. */
  async changed() {
    try {
      return await this.source.changed();
    } catch {
      return true;
    }
  }
  /** 12 §6: the gitdir moved or was deleted — the room greys out and keeps its history (no git call follows). */
  async gitDirGone() {
    const gitDir = this.spec.gitDir;
    if (gitDir === null) return false;
    try {
      return await this.deps.fs.lstat(gitDir) === null;
    } catch {
      return false;
    }
  }
  /** VIZ-14: stop folding at the last folded scene. */
  freeze() {
    if (!this.frozen) this.log(() => this.deps.log.write("UI_VIZ_INCIDENT_FROZEN"));
    this.frozen = true;
    this.freezeHeartbeat = this.status?.fields?.heartbeat_mono_ms ?? Number.NEGATIVE_INFINITY;
    this.pending = null;
    this.retryBuild = false;
    this.badges.add("UI_VIZ_INCIDENT_FROZEN");
  }
  /** VIZ-14: the room's daemon reports another state than incident, with a heartbeat newer than the one at the freeze that is fresh
   *  by 12 §3.3.6 (the overlay is not down). */
  thawed() {
    const f = this.status?.fields ?? null;
    return f !== null && f.state !== "incident" && f.heartbeat_mono_ms > this.freezeHeartbeat && this.overlay !== null && !this.overlay.down;
  }
  /** R-V19, 12 §6: a missing board or live object, a vanished ref, a git failure — the last scene stays; retried next tick. */
  noBoard(e) {
    this.badges.add("UI_VIZ_NO_BOARD");
    this.log(() => this.deps.log.error("UI_VIZ_NO_BOARD", e));
  }
  /** R-V46: the fold's self — the peer file, else status.json's peer_id, else zeros (the timeline does not depend on it). */
  self() {
    return youOf(this.peerFile, this.status) ?? ZERO_PEER;
  }
  badgeList() {
    return BADGE_ORDER.filter((b) => this.badges.has(b));
  }
  header() {
    return JSON.stringify([this.badgeList(), this.gone, this.win?.unknown ?? 0]);
  }
  model(w, card) {
    return { card, foldedAt: w.anchors.get(card.at.height) ?? null };
  }
  lastCards(w) {
    return w.cards.slice(-LAST_CARDS).map((c) => this.model(w, c));
  }
  /** Logging never breaks a tick. */
  log(fn) {
    try {
      fn();
    } catch {
    }
  }
};
function retainedFrom(w) {
  const floor = w.h1 - RETAIN_HEIGHTS;
  for (const p of w.points) if (p.h >= floor) return p.h;
  return floor;
}
function retain(w) {
  const lo = retainedFrom(w);
  if (lo <= w.lo) return;
  w.events = w.events.slice(firstAbove3(w.events, lo, eventHeight));
  w.cards = w.cards.slice(firstAbove3(w.cards, lo, cardHeight));
  w.lo = lo;
}
function firstHeight(h0) {
  return h0 === 0 ? 0 : h0 + 1;
}
function pointFor(w, from) {
  let c = w.points[0];
  for (const p of w.points) if (p.h <= from - 1) c = p;
  return c;
}

// src/viz/server/tokens.ts
import crypto from "node:crypto";
var LAUNCH_TTL_MS = 12e4;
var TOKEN_RE = /^[0-9a-f]{64}$/;
var TOKEN_BYTES = 32;
var INSTANCE_BYTES = 5;
function sha256(s) {
  return crypto.createHash("sha256").update(s, "utf8").digest();
}
function tokenEquals(presented, expected) {
  if (typeof presented !== "string" || !TOKEN_RE.test(presented)) return false;
  return crypto.timingSafeEqual(sha256(presented), sha256(expected));
}
var TokenAuthority = class {
  launch;
  instance;
  clock;
  anchor;
  /** Minted at construction, handed out by the one successful redemption. */
  session;
  redeemedOnce = false;
  revoked = false;
  /** launch and session: 32 bytes each from random; instance: 8 base32c characters. The TTL anchor is taken here. */
  constructor(random, clock) {
    this.launch = randomHex(random, TOKEN_BYTES);
    this.session = randomHex(random, TOKEN_BYTES);
    this.instance = base32c(random.bytes(INSTANCE_BYTES));
    this.clock = clock;
    this.anchor = anchorNow(clock);
  }
  /** Single use within 120 s own staleness; a second presentation → 'reused' and the session is revoked. Order: shape, mismatch,
   *  reused (a redeemed token has no TTL left to judge), expired. */
  redeem(presented) {
    if (presented === void 0 || !TOKEN_RE.test(presented)) return { ok: false, why: "shape" };
    if (!tokenEquals(presented, this.launch)) return { ok: false, why: "mismatch" };
    if (this.redeemedOnce) {
      this.revoked = true;
      return { ok: false, why: "reused" };
    }
    if (this.launchExpired()) return { ok: false, why: "expired" };
    this.redeemedOnce = true;
    return { ok: true, session: this.session, instance: this.instance };
  }
  /** True only for the session minted by the one redemption, until a reuse revokes it. */
  checkSession(presented) {
    if (!this.redeemedOnce || this.revoked || presented === void 0) return false;
    return tokenEquals(presented, this.session);
  }
  /** The launch token's 120 s are over (own staleness from construction). */
  launchExpired() {
    return ownStaleness(this.clock, this.anchor) > LAUNCH_TTL_MS;
  }
  redeemed() {
    return this.redeemedOnce;
  }
};

// src/viz/source/boundedRead.ts
import { closeSync, constants, fstatSync, lstatSync as lstatSync2, openSync, promises as fsp2, readSync } from "node:fs";
var NOFOLLOW = constants.O_NOFOLLOW;
var NONBLOCK = constants.O_NONBLOCK;
var OPEN_FLAGS = constants.O_RDONLY | (NOFOLLOW ?? 0) | (NONBLOCK ?? 0);
function codeOf2(e) {
  return typeof e === "object" && e !== null ? e.code : void 0;
}
function checkMax(max) {
  if (!Number.isSafeInteger(max) || max < 0) throw new RangeError(`BoundedReader: max must be a non-negative integer, got ${String(max)}`);
}
function openRefusal(e) {
  const code = codeOf2(e);
  if (code === "ENOENT" || code === "ENOTDIR") return null;
  if (code === "ELOOP" || code === "EMLINK" || code === "EISDIR") return "not_file";
  throw e;
}
function readOnceSync(path2, max) {
  let l;
  try {
    l = lstatSync2(path2);
  } catch (e) {
    if (codeOf2(e) === "ENOENT" || codeOf2(e) === "ENOTDIR") return null;
    throw e;
  }
  if (l.isSymbolicLink() || !l.isFile()) return "not_file";
  const buf = Buffer.allocUnsafe(max + 1);
  let fd;
  try {
    fd = openSync(path2, OPEN_FLAGS);
  } catch (e) {
    return openRefusal(e);
  }
  let n = 0;
  try {
    if (!fstatSync(fd).isFile()) return "not_file";
    while (n < buf.length) {
      const bytesRead = readSync(fd, buf, n, buf.length - n, null);
      if (bytesRead === 0) break;
      n += bytesRead;
    }
  } finally {
    closeSync(fd);
  }
  if (n > max) return "too_large";
  return Buffer.from(buf.subarray(0, n));
}
var realBoundedReader = {
  async read(path2, max) {
    checkMax(max);
    if (NOFOLLOW === void 0) return readOnceSync(path2, max);
    let h;
    try {
      h = await fsp2.open(path2, OPEN_FLAGS);
    } catch (e) {
      return openRefusal(e);
    }
    try {
      if (!(await h.stat()).isFile()) return "not_file";
      const buf = Buffer.alloc(max + 1);
      let n = 0;
      while (n < buf.length) {
        const { bytesRead } = await h.read(buf, n, buf.length - n, null);
        if (bytesRead === 0) break;
        n += bytesRead;
      }
      if (n > max) return "too_large";
      return Buffer.from(buf.subarray(0, n));
    } finally {
      await h.close();
    }
  }
};

// src/viz/source/demo.ts
import { createHash as createHash5 } from "node:crypto";
var DEMO_FORMAT = "cowork-viz-demo/1";
var DEMO_MAX_BYTES = 4 * 1024 * 1024;
var BUNDLED_DEMO_MAX_BYTES = 64 * 1024;
var CAPTION_TEXT_MAX = 120;
var ROOMS_MAX = 32;
var ROOM_RE = /^[a-z0-9]{1,8}$/;
var NAME_MAX = 40;
var BRANCH_MAX = 80;
var CS_PATHS_MAX2 = 256;
var CAPTION_CODE_RE = /^UI_VIZ_DEMO_CAPTION_[0-9]{1,2}$/;
var CLAIM_TREES_MAX = 1e3;
var CLAIM_PAIRS_MAX = 4096;
var CLAIM_ID_RE = /^[a-z2-7]{16}$/;
var ABSENT = "ABSENT";
var BOM = Buffer.from([239, 187, 191]);
var HEADER_KEYS = ["t", "format", "rooms"];
var ROOM_KEYS = ["room", "name", "branch"];
var COMMIT_KEYS = /* @__PURE__ */ new Set(["t", "room", "height", "writer", "protocol", "code", "cs", "csPaths", "ops", "held", "live", "claims"]);
var COMMIT_REQUIRED = ["t", "room", "height", "writer", "code", "cs", "csPaths", "ops"];
var CAPTION_KEYS = /* @__PURE__ */ new Set(["t", "room", "height", "code", "text"]);
var PROTOCOL_KEYS = ["proto", "regionSpec", "budget", "G_s", "S_s"];
var CODE_KEYS = ["changed", "seats", "base"];
var CLAIMS_KEYS = ["trees", "pairs"];
var Refusal = class {
  constructor(line) {
    this.line = line;
  }
};
function refuse3(line) {
  throw new Refusal(line);
}
var isObj4 = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
var has2 = (o, k) => Object.hasOwn(o, k);
var isStr3 = (v) => typeof v === "string";
var chars = (s) => [...s].length;
var exactKeys = (o, keys) => {
  const own2 = Object.keys(o);
  return own2.length === keys.length && keys.every((k) => has2(o, k));
};
var byUtf8 = (a, b) => Buffer.compare(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
var sha1 = (s) => createHash5("sha1").update(s, "utf8").digest("hex");
function splitLines(buf) {
  const out = [];
  let pos2 = 0;
  while (pos2 < buf.length) {
    const lf = buf.indexOf(10, pos2);
    const end = lf < 0 ? buf.length : lf;
    out.push(buf.subarray(pos2, end));
    pos2 = end + 1;
  }
  return out;
}
function record(bytes2, n) {
  if (bytes2.includes(13) || bytes2.includes(BOM)) refuse3(n);
  let text;
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes2);
  } catch {
    return refuse3(n);
  }
  let v;
  try {
    v = JSON.parse(text);
  } catch {
    return refuse3(n);
  }
  if (!isObj4(v)) refuse3(n);
  return v;
}
function parseHeader(r, n) {
  if (!exactKeys(r, HEADER_KEYS) || r["format"] !== DEMO_FORMAT) refuse3(n);
  const rooms = r["rooms"];
  if (!Array.isArray(rooms) || rooms.length < 1 || rooms.length > ROOMS_MAX) refuse3(n);
  const seen = /* @__PURE__ */ new Set();
  return rooms.map((x) => {
    if (!isObj4(x) || !exactKeys(x, ROOM_KEYS)) refuse3(n);
    const { room, name, branch } = x;
    if (!isStr3(room) || !ROOM_RE.test(room) || seen.has(room)) refuse3(n);
    if (!isStr3(name) || chars(name) < 1 || chars(name) > NAME_MAX || !isStr3(branch) || chars(branch) < 1 || chars(branch) > BRANCH_MAX) refuse3(n);
    seen.add(room);
    return { room, name, branch };
  });
}
function parseProtocol(v, n) {
  if (!isObj4(v) || !exactKeys(v, PROTOCOL_KEYS)) refuse3(n);
  const { proto, regionSpec, budget: budget2, G_s: g, S_s: s } = v;
  const positive2 = (x) => typeof x === "number" && Number.isFinite(x) && x > 0;
  if (typeof proto !== "number" || !Number.isSafeInteger(proto) || proto < 0 || !isStr3(regionSpec) || !positive2(budget2) || !positive2(g) || !positive2(s)) refuse3(n);
  return { proto, regionSpec, budget: budget2, G_s: g, S_s: s };
}
function csTrailerOf(v) {
  if (!isStr3(v)) return null;
  const { cs } = parseCsTrailers([{ key: "Cowork-CS", value: v }]);
  return cs.length === 1 ? cs[0] : null;
}
var pairId = (v) => isStr3(v) && (validId("op", v) || CLAIM_ID_RE.test(v));
function parseClaims(v, n) {
  if (!isObj4(v) || !exactKeys(v, CLAIMS_KEYS)) refuse3(n);
  const { trees, pairs } = v;
  if (!Array.isArray(trees) || trees.length > CLAIM_TREES_MAX || !Array.isArray(pairs) || pairs.length > CLAIM_PAIRS_MAX) refuse3(n);
  const treeKeys = /* @__PURE__ */ new Set();
  const outTrees = trees.map((t) => {
    if (!Array.isArray(t) || t.length !== 3) refuse3(n);
    const [commit, path2, entry] = t;
    if (!isOid(commit) || !isStr3(path2) || !validPathSyntax(path2) || !(entry === ABSENT || isOid(entry))) refuse3(n);
    const key = `${commit}\0${path2}`;
    if (treeKeys.has(key)) refuse3(n);
    treeKeys.add(key);
    return [commit, path2, entry];
  });
  const pairKeys = /* @__PURE__ */ new Set();
  const outPairs = pairs.map((p) => {
    if (!Array.isArray(p) || p.length !== 3) refuse3(n);
    const [c1, c2, overlap] = p;
    if (!pairId(c1) || !pairId(c2) || typeof overlap !== "boolean") refuse3(n);
    const key = `${c1}\0${c2}`;
    if (pairKeys.has(key)) refuse3(n);
    pairKeys.add(key);
    return [c1, c2, overlap];
  });
  return { trees: outTrees, pairs: outPairs };
}
function parseCommit(r, n, commits) {
  for (const k of Object.keys(r)) if (!COMMIT_KEYS.has(k)) refuse3(n);
  for (const k of COMMIT_REQUIRED) if (!has2(r, k)) refuse3(n);
  const room = r["room"];
  const list = isStr3(room) ? commits.get(room) : void 0;
  if (list === void 0) return refuse3(n);
  const height = r["height"];
  if (typeof height !== "number" || height !== list.length) refuse3(n);
  const writer = r["writer"];
  if (!(writer === null || isStr3(writer) && parseWriter(writer) !== null)) refuse3(n);
  if (has2(r, "protocol") !== (height === 0)) refuse3(n);
  const protocol = height === 0 ? parseProtocol(r["protocol"], n) : null;
  const code = r["code"];
  if (!isObj4(code) || !exactKeys(code, CODE_KEYS)) return refuse3(n);
  const { changed, seats, base } = code;
  if (typeof changed !== "boolean" || !Array.isArray(seats) || !seats.every(isStr3) || !(base === null || isOid(base))) refuse3(n);
  const cs = r["cs"];
  if (!Array.isArray(cs)) return refuse3(n);
  const csIds = /* @__PURE__ */ new Set();
  for (const v of cs) {
    const t = csTrailerOf(v);
    if (t === null) refuse3(n);
    csIds.add(t.csId);
  }
  const rawPaths = r["csPaths"];
  if (!isObj4(rawPaths)) return refuse3(n);
  const csPaths = /* @__PURE__ */ new Map();
  for (const key of Object.keys(rawPaths)) {
    if (!csIds.has(key)) refuse3(n);
    const paths = rawPaths[key];
    if (!Array.isArray(paths) || paths.length < 1 || paths.length > CS_PATHS_MAX2) refuse3(n);
    for (let i = 0; i < paths.length; i++) {
      const p = paths[i];
      if (!isStr3(p) || !validPathSyntax(p) || i > 0 && byUtf8(paths[i - 1], p) >= 0) refuse3(n);
    }
    csPaths.set(key, [...paths]);
  }
  const ops = r["ops"];
  if (!Array.isArray(ops) || ops.length > OPS_MAX_LINES) return refuse3(n);
  let bytes2 = 0;
  for (const o of ops) {
    if (!isStr3(o)) refuse3(n);
    const b = Buffer.byteLength(o, "utf8");
    bytes2 += b + 1;
    if (b > OP_MAX_LINE_BYTES || bytes2 > OPS_MAX_BYTES) refuse3(n);
  }
  const held = has2(r, "held") ? r["held"] : [];
  if (!Array.isArray(held) || !held.every(isStr3)) return refuse3(n);
  let live = null;
  if (has2(r, "live")) {
    const l = r["live"];
    if (!isOid(l) || changed !== true) refuse3(n);
    live = l;
  }
  const claims = has2(r, "claims") ? parseClaims(r["claims"], n) : null;
  return {
    room,
    height,
    writer,
    protocol,
    code: { changed, seats: [...seats], base },
    cs: [...cs],
    csPaths,
    ops: [...ops],
    held: [...held],
    live,
    claims,
    line: n
  };
}
function parseCaption(r, n, commits, captionCodes) {
  for (const k of Object.keys(r)) if (!CAPTION_KEYS.has(k)) refuse3(n);
  if (!has2(r, "room") || !has2(r, "height") || has2(r, "code") === has2(r, "text")) refuse3(n);
  const { room, height, code, text } = r;
  if (!isStr3(room) || !commits.has(room) || typeof height !== "number" || !Number.isSafeInteger(height) || height < 0) refuse3(n);
  if (has2(r, "code")) {
    if (!isStr3(code) || !CAPTION_CODE_RE.test(code) || !captionCodes.has(code)) refuse3(n);
    return { room, height, code, text: null };
  }
  if (!isStr3(text) || chars(text) < 1 || chars(text) > CAPTION_TEXT_MAX) refuse3(n);
  return { room, height, code: null, text };
}
function parse(buf, captionCodes) {
  const lines = splitLines(buf);
  if (lines.length === 0) refuse3(0);
  const head = record(lines[0], 1);
  if (head["t"] !== "header") refuse3(1);
  const rooms = parseHeader(head, 1);
  const commits = new Map(rooms.map((r) => [r.room, []]));
  const captions = [];
  for (let i = 1; i < lines.length; i++) {
    const n = i + 1;
    const r = record(lines[i], n);
    if (r["t"] === "commit") {
      const c = parseCommit(r, n, commits);
      commits.get(c.room).push(c);
    } else if (r["t"] === "caption") {
      captions.push({ c: parseCaption(r, n, commits, captionCodes), line: n });
    } else {
      refuse3(n);
    }
  }
  for (const { c, line } of captions) if (c.height >= commits.get(c.room).length) refuse3(line);
  return { rooms, commits, captions: captions.map((x) => x.c) };
}
function parseDemoLog(buf, captionCodes) {
  try {
    return parse(buf, captionCodes);
  } catch (e) {
    if (e instanceof Refusal) return { line: e.line };
    throw e;
  }
}
async function readDemoFile(path2, reader) {
  try {
    const r = await reader.read(path2, DEMO_MAX_BYTES);
    return Buffer.isBuffer(r) ? r : { line: 0 };
  } catch {
    return { line: 0 };
  }
}
function demoRoomId(salt, room) {
  return `r${base32c(createHash5("sha256").update(salt).update(Buffer.from(`demo:${room}`, "utf8")).digest()).slice(0, 8)}`;
}
var DemoRoomSource = class {
  kind = "demo";
  room;
  steps;
  protocol;
  constructor(room, commits) {
    this.room = room.room;
    commits.forEach((c, i) => {
      if (c.room !== room.room || c.height !== i) throw new RangeError(`DemoRoomSource: commit ${i} of room ${room.room} is ${c.room}:${c.height}`);
    });
    this.protocol = commits[0]?.protocol ?? null;
    if (commits.length > 0 && this.protocol === null) throw new RangeError(`DemoRoomSource: room ${room.room} has no height-0 protocol`);
    let liveCode = "";
    this.steps = commits.map((c) => {
      if (c.height === 0 || c.code.changed) liveCode = c.live ?? sha1(`${this.room}:${c.height}:live`);
      const { cs, paths: counts } = csOf(c.cs);
      const csPaths = /* @__PURE__ */ new Map();
      for (const [id, list] of c.csPaths) if (counts.get(id) === list.length) csPaths.set(id, [...list]);
      return {
        draft: toDraft({ liveCode, writer: c.writer === null ? null : parseWriter(c.writer), cs, protocol: this.protocol, opsLines: c.ops, checkpoint: null, heldIds: c.held }),
        oid: sha1(`${this.room}:${c.height}:board`),
        code: { changed: c.code.changed, shape: c.height === 0 ? "genesis" : c.code.base !== null ? "base_move" : "ordinary", seats: [...c.code.seats], base: c.code.base },
        csPaths
      };
    });
  }
  async tip() {
    const h = this.steps.length - 1;
    return h < 0 ? null : { height: h, key: `${this.room}:${h}` };
  }
  async changed() {
    return false;
  }
  /** A demo never moves: the tip itself is 'none', an earlier height of this room 'ff', anything else 'rewrite'. */
  async advance(last) {
    const t = await this.tip();
    if (t === null) return { kind: "gone" };
    if (last.key === t.key && last.height === t.height) return { kind: "none" };
    if (last.height >= 0 && last.height < t.height && last.key === `${this.room}:${last.height}`) return { kind: "ff", to: t };
    return { kind: "rewrite", to: t };
  }
  /** initialFoldState(protocol of height 0) at 0 (the state before B0); the fold state after height h for h > 0. */
  async startAt(h) {
    if (!Number.isSafeInteger(h) || h < 0 || h >= this.steps.length) throw new RangeError(`DemoRoomSource.startAt: no height ${h} in room ${this.room}`);
    let s = initialFoldState(this.protocol);
    if (h === 0) return s;
    for (let i = 0; i <= h; i++) s = foldCommit(s, this.steps[i].draft, ZERO_PEER).state;
    return s;
  }
  /** Frames of heights from…to (inclusive), folded from `start` (the state at from − 1). */
  async *frames(start, from, to, self) {
    if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from < 0 || to >= this.steps.length || from > to + 1) {
      throw new RangeError(`DemoRoomSource.frames: ${from}…${to} outside room ${this.room}'s heights 0…${this.steps.length - 1}`);
    }
    let prev = start;
    for (let h = from; h <= to; h++) {
      const s = this.steps[h];
      const f = foldFrame(prev, { height: h, oid: s.oid, draft: s.draft, csPaths: s.csPaths, code: s.code, malformed: false }, self);
      prev = f.after;
      yield f;
    }
  }
};
function csOf(values) {
  const { cs } = parseCsTrailers(values.map((value) => ({ key: "Cowork-CS", value })));
  return { cs, paths: new Map(cs.map((c) => [c.csId, c.paths])) };
}

// src/viz/source/git.ts
import { join as join2 } from "node:path";

// src/board/batchRead.ts
var READ_BATCH_MAX = 1280;
function isBoardReadFailure(r) {
  return "malformed" in r;
}
var WRITER_KEY = "Cowork-Writer";
var SEAT_KEY = "Cowork-Seat";
var BASE_KEY2 = "Cowork-Base";
var OPS_FILE = "ops.jsonl";
var PROTOCOL_FILE = "protocol.json";
var HELD_DIR2 = "held";
var CHECKPOINT_DIR = "checkpoint";
var STATE_FILE = "state.json";
var CHECKPOINT_STATE = `${CHECKPOINT_DIR}/${STATE_FILE}`;
var GIT_DIED = 128;
var ITEM_SUFFIXES = ["", "^{tree}", `:${OPS_FILE}`, `:${PROTOCOL_FILE}`, `:${HELD_DIR2}`, `:${CHECKPOINT_DIR}`, `:${CHECKPOINT_DIR}/${STATE_FILE}`];
var TREE_READ_MAX_BYTES = 65536;
function parseCommitObject2(oid, body) {
  return parseCommitObject(oid, body.toString("utf8"));
}
function writerOf2(trailers) {
  const writers = valuesOf(trailers, WRITER_KEY);
  return writers.length === 1 ? parseWriter(writers[0]) : null;
}
function valuesOf(trailers, key) {
  return trailers.filter((t) => t.key === key).map((t) => t.value);
}
function parsedCommit(oid, body) {
  try {
    return parseCommitObject2(oid, body);
  } catch {
    return null;
  }
}
function heldIdsOf(raw, hashBytes) {
  if (raw === null) return [];
  try {
    return subtreeNames(raw, hashBytes);
  } catch {
    return [];
  }
}
function liveRead(oid, body) {
  const info = parsedCommit(oid, body);
  if (info === null) return { oid, malformed: "unreadable" };
  const bases = valuesOf(info.trailers, BASE_KEY2);
  const { cs, paths } = parseCsTrailers(info.trailers);
  const base = bases.length === 1 ? bases[0] : void 0;
  return { oid, info, writer: writerOf2(info.trailers), seats: valuesOf(info.trailers, SEAT_KEY), cs, csPaths: paths, base: isOid(base) ? base : null };
}
function commitRefusal(e) {
  if (e === null) return "missing";
  if (e.type !== "commit") return "not_commit";
  return e.size > BOARD_COMMIT_OBJECT_MAX_BYTES ? "commit_too_large" : null;
}
var ofType = (e, type) => e !== null && e !== void 0 && e.type === type ? e : null;
function treeEntries(raw, hashBytes) {
  if (raw === void 0) return null;
  const entries = [];
  let pos2 = 0;
  while (pos2 < raw.length) {
    const sp = raw.indexOf(32, pos2);
    const nul = sp < 0 ? -1 : raw.indexOf(0, sp + 1);
    if (nul < 0 || nul === sp + 1 || nul + 1 + hashBytes > raw.length) return null;
    const mode = raw.toString("latin1", pos2, sp);
    if (!/^[0-7]+$/.test(mode)) return null;
    entries.push({ mode, name: raw.subarray(sp + 1, nul) });
    pos2 = nul + 1 + hashBytes;
  }
  return entries;
}
function findEntry(entries, path2) {
  const want = Buffer.from(path2, "utf8");
  for (const e of entries) {
    const n = e.name.length;
    if (n > want.length) continue;
    const cmp = Buffer.compare(want.subarray(0, n), e.name);
    if (cmp > 0) continue;
    if (cmp < 0) return null;
    if (n === want.length) return e;
    if (want[n] !== 47) continue;
    return modeType(e.mode) === "tree" ? e : null;
  }
  return null;
}
function recordBytes(e) {
  return Buffer.byteLength(`${e.oid} ${e.type} ${e.size}
`, "utf8") + e.size + 1;
}
async function check(git, names) {
  for (const n of names) if (/[\n\r]/.test(n)) throw new Error(`cat-file --batch-check: invalid object name ${JSON.stringify(n)}`);
  const r = await git.run(["cat-file", "--batch-check"], { stdin: Buffer.from(`${names.join("\n")}
`, "utf8") });
  return batchCheck(r.stdout, names.length);
}
function budget(wants, spent) {
  const queued = /* @__PURE__ */ new Map();
  let bytes2 = 0;
  for (let i = 0; i < wants.length; i++) {
    const fresh = /* @__PURE__ */ new Map();
    for (const e of wants[i]) if (e !== null && !queued.has(e.oid)) fresh.set(e.oid, e);
    let cost = 0;
    for (const e of fresh.values()) cost += recordBytes(e);
    if ((i > 0 || spent > 0) && spent + bytes2 + cost > BATCH_READ_MAX_BYTES) return { queued, next: i, bytes: bytes2 };
    bytes2 += cost;
    for (const [oid, e] of fresh) queued.set(oid, e);
  }
  return { queued, next: wants.length, bytes: bytes2 };
}
async function read(git, queued) {
  const bodies = /* @__PURE__ */ new Map();
  if (queued.size === 0) return bodies;
  const list = [...queued.values()];
  const r = await git.run(["cat-file", "--batch"], { stdin: Buffer.from(`${list.map((e) => e.oid).join("\n")}
`, "utf8") });
  batchObjects(r.stdout, list.length).forEach((o, i) => {
    const e = list[i];
    if (o === null || o.type !== e.type || o.body.length !== e.size) throw new Error(`cat-file --batch disagrees with --batch-check on ${e.oid}`);
    bodies.set(e.oid, o.body);
  });
  return bodies;
}
function checkItems(n, what) {
  if (n > READ_BATCH_MAX) throw new RangeError(`${what}: ${n} items > ${READ_BATCH_MAX} in one batch`);
}
function gitDied(e) {
  return e instanceof GitCommandError && e.code === GIT_DIED;
}
async function roundOrItems(whole, count, one, unreadable) {
  try {
    const { reads: reads2, next } = await whole();
    return { reads: reads2, next };
  } catch (e) {
    if (!gitDied(e)) throw e;
  }
  const reads = [];
  let spent = 0;
  for (let i = 0; i < count; i++) {
    let r;
    try {
      r = await one(i, reads, spent);
    } catch (e) {
      if (!gitDied(e)) throw e;
      r = { reads: [unreadable(i)], next: 1, bytes: 0 };
    }
    if (r.next === 0) return { reads, next: i };
    spent += r.bytes;
    reads.push(r.reads[0]);
  }
  return { reads, next: count };
}
function lostObject(p, bodies) {
  if (p.root === null) return true;
  if (!p.unresolved) return false;
  const hashBytes = p.oid.length / 2;
  const top = treeEntries(bodies.get(p.root.oid), hashBytes);
  if (top === null) return false;
  const lost = (entries, name, type, rec) => {
    if (rec !== null) return false;
    const e2 = findEntry(entries, name);
    return e2 !== null && modeType(e2.mode) === type;
  };
  if (lost(top, OPS_FILE, "blob", p.raw.ops) || lost(top, PROTOCOL_FILE, "blob", p.raw.protocol) || lost(top, HELD_DIR2, "tree", p.raw.held)) return true;
  if (p.raw.ckState !== null) return false;
  const e = findEntry(top, CHECKPOINT_STATE);
  if (e === null) return false;
  if (e.name.length === Buffer.byteLength(CHECKPOINT_STATE, "utf8")) return modeType(e.mode) === "blob";
  if (p.ckDir === null) return true;
  if (p.ckDir.type !== "tree") return false;
  const sub = treeEntries(bodies.get(p.ckDir.oid), hashBytes);
  return sub !== null && lost(sub, STATE_FILE, "blob", null);
}
async function readBoardCommits(git, items, opts = {}) {
  checkItems(items.length, "readBoardCommits");
  for (const { oid, height } of items) {
    if (!isOid(oid) || !Number.isSafeInteger(height) || height < 0) throw new TypeError(`readBoardCommits: invalid item ${JSON.stringify({ oid, height })}`);
  }
  if (items.length === 0) return { reads: [], next: 0 };
  const withLive = opts.withLive === true;
  const prevLive = opts.prevLive ?? null;
  return roundOrItems(
    () => boardRound(git, items, withLive, prevLive, 0),
    items.length,
    // The preceding item's live commit, as the caller of a next round passes it (null after a failure).
    (i, done, spent) => boardRound(git, [items[i]], withLive, i === 0 ? prevLive : liveCodeOf(done[i - 1]), spent),
    (i) => ({ oid: items[i].oid, height: items[i].height, malformed: "unreadable" })
  );
}
function liveCodeOf(r) {
  return isBoardReadFailure(r) ? null : r.liveCode;
}
async function boardRound(git, items, withLive, prevLive, spent) {
  const per = ITEM_SUFFIXES.length + (withLive ? 1 : 0);
  const names = [];
  for (const { oid, height } of items) {
    for (const s of ITEM_SUFFIXES) names.push(`${oid}${s}`);
    if (withLive) names.push(`${oid}^${height === 0 ? 1 : 2}`);
  }
  const recs = await check(git, names);
  const plans = items.map(({ oid, height }, i) => {
    const [commit = null, root = null, ops = null, protocol = null, held = null, ckDir = null, ckState = null, live = null] = recs.slice(per * i, per * i + per);
    const refused = commitRefusal(commit);
    const entries = { root: ofType(root, "tree"), ops: ofType(ops, "blob"), protocol: ofType(protocol, "blob"), held: ofType(held, "tree"), checkpoint: ofType(ckState, "blob") };
    const over = refused === null ? capViolation(entries) : null;
    const unresolved = [root, ops, protocol, held, ckDir, ckState].some((r) => r === null);
    return { oid, height, commit, refused, root, ckDir, raw: { ops, protocol, held, ckState }, entries, over, unresolved, live: withLive ? live : null };
  });
  const laterLives = /* @__PURE__ */ new Set();
  plans.forEach((p, i) => {
    if (i > 0 && p.refused === null && p.over === null && p.live !== null) laterLives.add(p.live.oid);
  });
  const smallTree = (e) => e !== null && e.type === "tree" && e.size <= TREE_READ_MAX_BYTES ? e : null;
  const { queued, next, bytes: bytes2 } = budget(plans.map((p, i) => {
    if (p.refused !== null) return [];
    if (p.over !== null) return p.over.reason === "entry_missing" && p.unresolved ? [p.commit, smallTree(p.root), p.raw.ckState === null ? smallTree(p.ckDir) : null] : [p.commit];
    const want = [p.commit, p.entries.ops, p.entries.protocol, p.entries.held];
    if (p.height % CHECKPOINT_EVERY === 0) want.push(p.entries.checkpoint);
    if (p.unresolved) want.push(smallTree(p.root), p.raw.ckState === null ? smallTree(p.ckDir) : null);
    if (p.live !== null && commitRefusal(p.live) === null && !(i === 0 && p.live.oid === prevLive && !laterLives.has(p.live.oid))) want.push(p.live);
    return want;
  }), spent);
  const bodies = await read(git, queued);
  const body = (e) => e === null ? null : bodies.get(e.oid) ?? null;
  const out = [];
  for (const p of plans.slice(0, next)) {
    const { oid, height } = p;
    let res;
    const info = p.refused === null ? parsedCommit(oid, body(p.commit)) : null;
    const last = info === null ? void 0 : info.parents[info.parents.length - 1];
    if (p.refused !== null) res = { oid, height, malformed: p.refused };
    else if (info === null) res = { oid, height, malformed: "unreadable" };
    else if (last === void 0) res = { oid, height, malformed: "no_parent" };
    else if (p.over !== null && p.over.reason !== "entry_missing") res = { oid, height, malformed: p.over.reason };
    else if (lostObject(p, bodies)) res = { oid, height, malformed: "missing" };
    else if (p.over !== null) res = { oid, height, malformed: p.over.reason };
    else {
      const { cs, paths } = parseCsTrailers(info.trailers);
      const checkpoint = height % CHECKPOINT_EVERY === 0 ? body(p.entries.checkpoint) : null;
      const prev = out.length === 0 ? prevLive : liveCodeOf(out[out.length - 1]);
      res = {
        oid,
        parents: [...info.parents],
        firstParent: info.parents.length >= 2 ? info.parents[0] : null,
        liveCode: last,
        writer: writerOf2(info.trailers),
        cs,
        protocol: readProtocol(body(p.entries.protocol)),
        opsLines: opsLinesOf(body(p.entries.ops)),
        checkpoint: checkpoint === null ? null : Buffer.from(checkpoint),
        heldIds: heldIdsOf(body(p.entries.held), oid.length / 2),
        height,
        info,
        csPaths: paths,
        live: withLive ? liveOf(p.live, info, height, last, prev, bodies) : null
      };
    }
    out.push(res);
  }
  return { reads: out, next, bytes: bytes2 };
}
function liveOf(rec, info, height, last, prev, bodies) {
  if (info.parents.length !== (height === 0 ? 1 : 2)) return { oid: last, malformed: "not_commit" };
  if (rec === null) return { oid: last, malformed: "missing" };
  if (rec.oid === prev) return "same";
  const refused = commitRefusal(rec);
  if (refused !== null) return { oid: rec.oid, malformed: refused };
  const b = bodies.get(rec.oid);
  if (b === void 0) throw new Error(`readBoardCommits: live commit ${rec.oid} was not read`);
  return liveRead(rec.oid, b);
}

// src/viz/source/git.ts
var REVPARSE_SAFETY_MS = 6e4;
var FF_PAGE = READ_BATCH_MAX + 1;
var FOLD_CACHE_MAX = 16;
var SEED_CHUNK = CHECKPOINT_EVERY;
var NO_LIVE = "0".repeat(40);
var BoardObjectMissingError = class extends Error {
  height;
  oid;
  constructor(height, oid) {
    super(`a board or live object of height ${height} is missing`);
    this.name = "BoardObjectMissingError";
    this.height = height;
    this.oid = oid;
  }
};
var samePair = (a, b) => a === null || b === null ? a === b : a.size === b.size && a.mtimeNs === b.mtimeNs;
var samePairs = (a, b) => a.length === b.length && a.every((x, i) => samePair(x, b[i]));
function stepOf(r, prev) {
  if (isBoardReadFailure(r)) {
    if (r.malformed === "missing") throw new BoardObjectMissingError(r.height, r.oid);
    const p = prev ?? { liveCode: NO_LIVE, protocol: readProtocol(null), seats: [], base: null };
    return {
      input: { height: r.height, oid: r.oid, draft: noopDraft(p), csPaths: /* @__PURE__ */ new Map(), code: { changed: false, shape: null, seats: [], base: null }, malformed: true },
      seed: p
    };
  }
  const live = r.live;
  const changed = prev === null || r.liveCode !== prev.liveCode;
  let code;
  if (live === "same" || live === null) {
    code = { changed: false, shape: null, seats: prev === null ? [] : [...prev.seats], base: prev?.base ?? null };
  } else if ("malformed" in live) {
    if (live.malformed === "missing") throw new BoardObjectMissingError(r.height, live.oid ?? r.liveCode);
    code = { changed, shape: null, seats: [], base: null };
  } else {
    const shape = r.height === 0 ? liveShape(live.info, null) : changed && prev !== null ? liveShape(live.info, prev.liveCode) : null;
    code = { changed, shape, seats: [...live.seats], base: live.base };
  }
  const draft = toDraft({ liveCode: r.liveCode, writer: r.writer, cs: r.cs, protocol: r.protocol, opsLines: r.opsLines, checkpoint: r.checkpoint, heldIds: r.heldIds });
  return {
    input: { height: r.height, oid: r.oid, draft, csPaths: r.csPaths, code, malformed: false },
    seed: { liveCode: r.liveCode, protocol: r.protocol, seats: code.seats, base: code.base }
  };
}
var GitRoomSource = class {
  kind = "git";
  git;
  fs;
  clock;
  ref;
  refFile;
  packedRefs;
  reftable;
  pinned = null;
  oids = /* @__PURE__ */ new Map();
  /** The stat pairs taken just before the rev-parse of the last tip() or advance() that succeeded; null before one, after a failed one or when the stat failed. */
  baseline = null;
  /** Δmono anchor of the safety net: the rev-parse of the last successful tip() or advance(), or the last time the net fired. */
  resolvedAt = null;
  /** The seed after the last height folded or read on the pinned chain. */
  seed = null;
  /**
   * startAt's folded states at checkpoint heights whose checkpoint does not parse, by height, each with the board oid at that
   * height (the state is a function of that commit's first-parent chain, so an entry is served only while the pinned chain
   * holds the same oid there — across ff, rewrites above it and re-pins alike); insertion order = recency, ≤ FOLD_CACHE_MAX.
   */
  folds = /* @__PURE__ */ new Map();
  /**
   * startAt(h, upTo)'s reads above h (from h + 1; from 0 when h = 0) on the pin `pin`, with the prevLive they were read after: the
   * first batch of the next frames() from `from` (batchReads). Dropped by the next pin, startAt, or the frames() call that takes them.
   */
  ahead = null;
  constructor(spec, git, deps) {
    if (spec.kind !== "git" || spec.gitDir === null || spec.boardRef === null) throw new Error("GitRoomSource: a git room needs a gitDir and a board ref");
    this.git = git;
    this.fs = deps.fs;
    this.clock = deps.clock;
    this.ref = spec.boardRef;
    this.refFile = join2(spec.gitDir, ...spec.boardRef.split("/"));
    this.packedRefs = join2(spec.gitDir, "packed-refs");
    this.reftable = join2(spec.gitDir, "reftable");
  }
  /** (size, mtime) of <gitdir>/refs/cowork-remote/<e>/board, <gitdir>/packed-refs and, when <gitdir>/reftable/ exists, reftable/tables.list. */
  async statPairs() {
    const pair = async (p) => {
      const l = await this.fs.lstat(p);
      return l === null ? null : { size: l.size, mtimeNs: l.mtimeNs };
    };
    const out = [await pair(this.refFile), await pair(this.packedRefs)];
    const rt = await this.fs.lstat(this.reftable);
    if (rt !== null && rt.isDirectory) out.push(await pair(join2(this.reftable, "tables.list")));
    return out;
  }
  /** A stat pair differs from the pairs taken before the last rev-parse (a stat error counts as a change), or 60 s passed since that rev-parse or since the net last fired. No git process. */
  async changed() {
    let pairs;
    try {
      pairs = await this.statPairs();
    } catch {
      return true;
    }
    if (this.baseline === null || !samePairs(pairs, this.baseline)) return true;
    const now = this.clock.monoMs();
    if (this.resolvedAt === null || now - this.resolvedAt >= REVPARSE_SAFETY_MS) {
      this.resolvedAt = now;
      return true;
    }
    return false;
  }
  /**
   * rev-parse of the board ref (the stat pairs taken first, so an update between the two is seen next tick) and the pin; when it is
   * new, its newest FF_PAGE commits in one rev-list page (R-V31's form): a shorter page is the whole chain and gives the height, a
   * full one needs rev-list --count. The page's oids are kept by height: they hold every height of a first window (≤ 1,279), so
   * building it lists nothing more (viz-hosted-perf; 12 §3.12 row 4).
   */
  async tip() {
    return this.resolving(async (oid) => {
      if (oid === null) return this.pin(null, false);
      if (this.pinned !== null && this.pinned.oid === oid) return { height: this.pinned.height, key: oid };
      const page = await this.git.chain(oid, 0, FF_PAGE);
      const height = page.length < FF_PAGE ? page.length - 2 : await this.git.chainCount(oid) - 2;
      const to = this.pin({ oid, height }, false);
      if (to !== null) {
        page.forEach((o, i) => {
          if (height - i >= 0) this.oids.set(height - i, o);
        });
      }
      return to;
    });
  }
  /**
   * R-V31: re-resolve; the ref gone → 'gone'; the same oid → 'none'; else the new tip's newest 1,281 commits: the last folded
   * oid at index n → 'ff' to last.height + n; not on a full page → rev-list --count and the one commit at last.height
   * (--skip) tell a catch-up beyond 1,280 ('ff') from a rewrite; not on a shorter page (the whole chain) → 'rewrite'.
   */
  async advance(last) {
    return this.resolving(async (oid) => {
      if (oid === null) {
        this.pin(null, false);
        return { kind: "gone" };
      }
      if (oid === last.key) {
        this.pin({ oid, height: last.height }, this.pinned?.oid === oid);
        return { kind: "none" };
      }
      const page = await this.git.chain(oid, 0, FF_PAGE);
      const n = page.indexOf(last.key);
      let height;
      let kind = "rewrite";
      if (n > 0) {
        height = last.height + n;
        kind = "ff";
      } else if (page.length < FF_PAGE) {
        height = page.length - 2;
      } else {
        height = await this.git.chainCount(oid) - 2;
        if (height > last.height && (await this.git.chain(oid, height - last.height, 1))[0] === last.key) kind = "ff";
      }
      if (height < 0) {
        this.pin(null, false);
        return { kind: "gone" };
      }
      const to = this.pin({ oid, height }, kind === "ff" && this.pinned?.oid === last.key);
      page.forEach((o, i) => {
        if (height - i >= 0) this.oids.set(height - i, o);
      });
      return { kind, to };
    });
  }
  /**
   * initialFoldState(protocol of B0) at 0; for h % 256 === 0, parseFold(checkpoint/state.json at h) when it parses at its
   * own height (trusted as a joiner trusts it, glossary §24 default 9), else the state below (this rule, one checkpoint
   * down) folded up to h — that state is cached for h and its board oid (FOLD_CACHE_MAX), and a cached state is served
   * (a copy) before anything is read, so a run of unparseable checkpoints is folded up once, from the last good state. The
   * board commit at h is read with its live commit, which seeds frames from h + 1 (after a cached state, frames reads it).
   *
   * upTo (viz-hosted-perf; the store's first window, 12 §3.12 row 4): the frames the caller folds next end at upTo. When h…upTo
   * fit one batch (≤ READ_BATCH_MAX heights, as a first window's ≤ 1,279 always do), they are listed and read with h in one
   * --batch-check/--batch pair, and the next frames() call from h (h = 0) or h + 1 takes its first batch from those reads instead
   * of reading it again: the same reads, as readBoardCommits gives each item the previous item's liveCode as its prevLive.
   */
  async startAt(h, upTo) {
    const pin = this.requirePin();
    if (!Number.isSafeInteger(h) || h < 0 || h > pin.height || h % CHECKPOINT_EVERY !== 0) throw new RangeError(`GitRoomSource.startAt: ${h} is not a checkpoint height of the pinned tip (0…${pin.height})`);
    this.ahead = null;
    const one = upTo !== void 0 && Number.isSafeInteger(upTo) && upTo >= h && upTo <= pin.height && upTo - h < READ_BATCH_MAX;
    return this.startFrom(pin, h, one ? upTo : h, one);
  }
  /**
   * startAt(h) reading h…to with h (to = h: h alone), its reads above h kept for frames() when `keep`; the fold-up below an
   * unparseable checkpoint comes back here with h alone.
   */
  async startFrom(pin, h, to, keep) {
    if (h > 0) {
      await this.list(h, to);
      const hit = this.folds.get(h);
      if (hit !== void 0 && hit.oid === this.oids.get(h)) {
        this.folds.delete(h);
        this.folds.set(h, hit);
        return structuredClone(hit.state);
      }
    }
    const reads = (await this.readSteps(range(h, to), null)).map((x) => x.read);
    const read2 = reads[0];
    const oid = this.oids.get(h);
    if (isBoardReadFailure(read2)) {
      if (read2.malformed === "missing") throw new BoardObjectMissingError(h, read2.oid);
    } else {
      this.seed = { height: h, oid, seed: stepOf(read2, null).seed };
      if (keep && (h === 0 || to > h)) this.ahead = { pin: pin.oid, from: h === 0 ? 0 : h + 1, prevLive: h === 0 ? null : read2.liveCode, reads: h === 0 ? reads : reads.slice(1) };
    }
    if (h === 0) return initialFoldState(isBoardReadFailure(read2) ? readProtocol(null) : read2.protocol);
    const s = isBoardReadFailure(read2) || read2.checkpoint === null ? null : parseFold(read2.checkpoint);
    if (s !== null && s.height === h) return s;
    const below = await this.startFrom(pin, h - CHECKPOINT_EVERY, h - CHECKPOINT_EVERY, false);
    let state = below;
    for await (const f of this.frames(below, h === CHECKPOINT_EVERY ? 0 : h - CHECKPOINT_EVERY + 1, h, ZERO_PEER)) state = f.after;
    this.folds.delete(h);
    this.folds.set(h, { oid, state: structuredClone(state) });
    for (const k of this.folds.keys()) {
      if (this.folds.size <= FOLD_CACHE_MAX) break;
      this.folds.delete(k);
    }
    return state;
  }
  /** Frames of heights from…to of the pinned tip, folded from `start` (the state at from − 1): one listing, reads in batches of ≤ 1,280. */
  async *frames(start, from, to, self) {
    const pin = this.requirePin();
    if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from < 0 || to > pin.height || from > to + 1) {
      throw new RangeError(`GitRoomSource.frames: ${from}…${to} outside the pinned tip's heights 0…${pin.height}`);
    }
    if (from > to) return;
    if (start.height !== from - 1) throw new RangeError(`GitRoomSource.frames: a start state at height ${start.height} does not precede height ${from}`);
    await this.list(Math.max(0, from - 1), to);
    let seed = from === 0 ? null : await this.seedAt(from - 1);
    let prev = start;
    for (let b = from; b <= to; b += READ_BATCH_MAX) {
      const e = Math.min(to, b + READ_BATCH_MAX - 1);
      const steps = [];
      for (const read2 of await this.batchReads(b, e, seed?.liveCode ?? null)) {
        const s = stepOf(read2, seed);
        steps.push(s);
        seed = s.seed;
      }
      this.seed = { height: e, oid: this.oids.get(e), seed };
      for (const s of steps) {
        const f = foldFrame(prev, s.input, self);
        prev = f.after;
        yield f;
      }
    }
  }
  // ---- internals --------------------------------------------------------------------------------------------
  requirePin() {
    if (this.pinned === null) throw new Error("GitRoomSource: no pinned tip (call tip() or advance() first)");
    return this.pinned;
  }
  /**
   * The stat pairs (taken first, so an update between them and the rev-parse is seen next tick), rev-parse --verify -q of
   * the board ref, then `op` with its oid. The pairs become changed()'s baseline, and the rev-parse resets the safety net,
   * only when the whole operation succeeds; a failure at or after the rev-parse (a transient git error, the watchdog kill,
   * a ref naming a non-commit) leaves no baseline, so the next changed() is true and the store retries next tick instead of
   * waiting for the 60 s net (the pin is unchanged: every pin() call follows the last git call that can fail).
   */
  async resolving(op) {
    let pairs;
    try {
      pairs = await this.statPairs();
    } catch {
      pairs = null;
    }
    try {
      const oid = await this.git.revParse(this.ref);
      const at = this.clock.monoMs();
      const out = await op(oid);
      this.baseline = pairs;
      this.resolvedAt = at;
      return out;
    } catch (e) {
      this.baseline = null;
      throw e;
    }
  }
  /** Pins p (null: none). keep: p extends the old pin's chain, so its oids by height stay valid; otherwise they are dropped. */
  pin(p, keep) {
    if (p !== null && p.height < 0) p = null;
    this.ahead = null;
    if (!keep) {
      this.oids = /* @__PURE__ */ new Map();
      this.seed = null;
    }
    this.pinned = p;
    if (p === null) return null;
    this.oids.set(p.height, p.oid);
    return { height: p.height, key: p.oid };
  }
  /** The oids of heights lo…hi of the pinned chain: those not yet known in one rev-list. */
  async list(lo, hi) {
    const pin = this.requirePin();
    let top = hi;
    while (top >= lo && this.oids.has(top)) top--;
    let bottom = lo;
    while (bottom <= top && this.oids.has(bottom)) bottom++;
    if (top < bottom) return;
    const got = await this.git.chain(pin.oid, pin.height - top, top - bottom + 1);
    if (got.length !== top - bottom + 1) throw new Error(`GitRoomSource: the first-parent chain of the pinned tip is shorter than its count`);
    got.forEach((o, i) => this.oids.set(top - i, o));
  }
  /**
   * The reads of heights b…e for frames() with `prevLive` (the liveCode of the draft at b − 1): startAt(h, upTo)'s reads when they
   * start at b with the same prevLive on the same pin and cover e (taken once: they are the reads readSteps would give, item by
   * item), else readSteps.
   */
  async batchReads(b, e, prevLive) {
    const a = this.ahead;
    if (a !== null && a.from === b && a.prevLive === prevLive && a.pin === this.pinned?.oid && e - b < a.reads.length) {
      this.ahead = null;
      return a.reads.slice(0, e - b + 1);
    }
    return (await this.readSteps(range(b, e), prevLive)).map((x) => x.read);
  }
  /**
   * Reads the board commits at `heights` (≤ READ_BATCH_MAX, ascending, oids known) with their live commits, call after call
   * from `next` (R-V69), prevLive carried across calls as the last draft's liveCode (a no-op draft keeps the previous one).
   */
  async readSteps(heights, prevLive) {
    await this.list(heights[0], heights[heights.length - 1]);
    const items = heights.map((h) => ({ oid: this.oids.get(h), height: h }));
    const out = [];
    let live = prevLive;
    while (out.length < items.length) {
      const { reads, next } = await readBoardCommits(this.git, items.slice(out.length), { withLive: true, prevLive: live });
      if (next === 0) throw new Error("GitRoomSource: a batched read made no progress");
      for (const read2 of reads) {
        out.push({ read: read2 });
        if (!isBoardReadFailure(read2)) live = read2.liveCode;
      }
    }
    return out;
  }
  /**
   * The seed of height h: the last frame's when it is h of this chain; else h read with its live commit — and when h is a
   * malformed board commit (a no-op draft carries the previous draft), the readable draft below it, read downward in chunks
   * of 256 (genesis-less chains end at a fixed placeholder). A missing object on the way throws.
   */
  async seedAt(h) {
    const known = this.seed;
    if (known !== null && known.height === h && known.oid === this.oids.get(h)) return known.seed;
    let window = [h];
    let found = null;
    for (; ; ) {
      const reads = await this.readSteps(window, null);
      const firstOk = reads.findIndex((x) => !isBoardReadFailure(x.read));
      if (firstOk >= 0) {
        for (const { read: read2 } of reads.slice(firstOk)) found = stepOf(read2, found).seed;
        break;
      }
      for (const { read: read2 } of reads) stepOf(read2, null);
      if (window[0] === 0) break;
      const hi = window[0] - 1;
      window = range(Math.max(0, hi - SEED_CHUNK + 1), hi);
    }
    const seed = found ?? { liveCode: NO_LIVE, protocol: readProtocol(null), seats: [], base: null };
    this.seed = { height: h, oid: this.oids.get(h), seed };
    return seed;
  }
};
function range(lo, hi) {
  return Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
}

// src/viz/source/rooms.ts
import { createHash as createHash6 } from "node:crypto";
import { posix as posix3, win32 as win324 } from "node:path";

// src/data/canonRoot.ts
import { posix as posix2, win32 as win323 } from "node:path";
function stripTrailing(p, path2) {
  const root = path2.parse(p).root;
  let s = p;
  while (s.length > root.length && (s.endsWith("/") || path2 === win323 && s.endsWith("\\"))) s = s.slice(0, -1);
  return s;
}
var UNRESOLVABLE = /* @__PURE__ */ new Set(["ENOENT", "ENOTDIR", "ELOOP"]);
function resolvedOrNull(p, probe) {
  if (!probe.exists(p)) return null;
  try {
    return probe.realpathNative(p);
  } catch (e) {
    const code = typeof e === "object" && e !== null ? e.code : void 0;
    if (typeof code === "string" && UNRESOLVABLE.has(code)) return null;
    throw e;
  }
}
function canonRoot(p, probe, platform) {
  const path2 = platform === "win32" ? win323 : posix2;
  let cur = stripTrailing(platform === "win32" ? p.replace(/\//g, "\\") : p, path2);
  const rest = [];
  let resolved = resolvedOrNull(cur, probe);
  while (resolved === null) {
    const parent = path2.dirname(cur);
    if (parent === cur) break;
    rest.unshift(path2.basename(cur));
    cur = parent;
    resolved = resolvedOrNull(cur, probe);
  }
  const base = resolved ?? cur;
  let out = rest.length === 0 ? base : path2.join(base, ...rest);
  if (platform === "win32") out = out.replace(/\\/g, "/").replace(/^([A-Za-z]):/, (_m, d) => `${d.toLowerCase()}:`);
  return out.normalize("NFC");
}

// src/git/enc.ts
import { Buffer as Buffer2 } from "node:buffer";
var ENC_MAX_BYTES = 150;
var EncTooLongError = class extends Error {
  constructor(message) {
    super(message);
    this.name = "EncTooLongError";
  }
};
var LONE_SURROGATE3 = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
function isUnreservedByte(b) {
  return b >= 48 && b <= 57 || // 0-9
  b >= 65 && b <= 90 || // A-Z
  b >= 97 && b <= 122 || // a-z
  b === 95 || // _
  b === 45;
}
function enc(branch) {
  if (branch.length === 0) {
    throw new Error("enc: the branch name is empty");
  }
  if (LONE_SURROGATE3.test(branch)) {
    throw new Error("enc: the branch name contains a lone UTF-16 surrogate");
  }
  let out = "";
  for (const b of Buffer2.from(branch, "utf8")) {
    out += isUnreservedByte(b) ? String.fromCharCode(b) : "%" + b.toString(16).toUpperCase().padStart(2, "0");
    if (out.length > ENC_MAX_BYTES) {
      throw new EncTooLongError(`enc: the encoded branch name exceeds ${ENC_MAX_BYTES} bytes`);
    }
  }
  return out;
}

// src/viz/source/rooms.ts
var ROOMS_MAX2 = 32;
var ADMIT_POOL = 8;
var BOARD_REF = /^refs\/cowork-remote\/([^/]+)\/board$/;
var ENC_FORM = /^(?:[A-Za-z0-9_-]|%[0-9A-F]{2})+$/;
function roomId(salt, canonical) {
  const d = createHash6("sha256").update(salt).update(Buffer.from(canonical, "utf8")).digest();
  return `r${base32c(d).slice(0, 8)}`;
}
function decodeEnc(e) {
  if (typeof e !== "string" || !ENC_FORM.test(e)) return null;
  const bytes2 = [];
  for (let i = 0; i < e.length; i++) {
    if (e[i] === "%") {
      bytes2.push(parseInt(e.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      bytes2.push(e.charCodeAt(i));
    }
  }
  const b = Buffer.from(bytes2).toString("utf8");
  try {
    return enc(b) === e ? b : null;
  } catch {
    return null;
  }
}
var byUnits = (a, b) => a < b ? -1 : a > b ? 1 : 0;
async function gitDirOf(path2, deps) {
  const p = deps.platform === "win32" ? win324 : posix3;
  const dotGit = p.join(path2, ".git");
  const l = await deps.fs.lstat(dotGit);
  if (l === null || !l.isDirectory || l.isSymbolicLink) return null;
  return deps.fs.realpath(dotGit);
}
async function admit(path2, gitDir, deps) {
  const boards = [];
  for (const { ref } of await deps.git(gitDir).remoteRefs()) {
    const m = BOARD_REF.exec(ref);
    const branch = m === null ? null : decodeEnc(m[1]);
    if (branch !== null) boards.push({ ref, branch });
  }
  let pick;
  if (boards.length === 1) {
    pick = boards[0];
  } else if (boards.length > 1) {
    const s = await readStatus(gitDir, null, { fs: deps.fs, reader: deps.reader });
    const want = s.unreadable ? void 0 : s.fields?.branch;
    const matching = boards.filter((b) => b.branch === want);
    if (matching.length === 1) pick = matching[0];
  }
  if (pick === void 0) return null;
  const canonical = canonRoot(path2, deps.probe, deps.platform);
  return {
    canonical,
    spec: { id: roomId(deps.salt, canonical), kind: "git", label: posix3.basename(canonical), branch: pick.branch, gitDir, boardRef: pick.ref, canonicalRoot: canonical }
  };
}
async function inPool(items, size2, f) {
  const out = new Array(items.length);
  let next = 0;
  let failed = false;
  const worker = async () => {
    while (!failed && next < items.length) {
      const i = next++;
      let r;
      try {
        r = await f(items[i]);
      } catch {
        r = null;
      }
      if (r === null) failed = true;
      else out[i] = r;
    }
  };
  await Promise.all(Array.from({ length: Math.min(size2, items.length) }, () => worker()));
  return failed ? null : out;
}
async function discoverRooms(repos, deps) {
  if (repos.length === 0) return { refuse: "RF_VIZ_NO_ROOMS" };
  const refuse4 = { refuse: "RF_VIZ_REPO_NOT_LIVE" };
  const firstOf = /* @__PURE__ */ new Map();
  for (let i = 0; i < repos.length; i++) {
    let gitDir;
    try {
      gitDir = await gitDirOf(repos[i], deps);
    } catch {
      gitDir = null;
    }
    if (gitDir === null) return refuse4;
    if (!firstOf.has(gitDir)) firstOf.set(gitDir, i);
  }
  const found = await inPool([...firstOf], ADMIT_POOL, ([gitDir, i]) => admit(repos[i], gitDir, deps));
  if (found === null) return refuse4;
  const byRoot = /* @__PURE__ */ new Map();
  for (const f of found) if (!byRoot.has(f.canonical)) byRoot.set(f.canonical, f);
  const all = [...byRoot.values()].sort((a, b) => byUnits(a.spec.label, b.spec.label) || byUnits(a.canonical, b.canonical));
  return { rooms: all.slice(0, ROOMS_MAX2).map((f) => f.spec), more: Math.max(0, all.length - ROOMS_MAX2) };
}

// src/viz/source/vizGit.ts
import { isAbsolute as isAbsolute2, join as join3 } from "node:path";

// src/git/runner.ts
import { spawn as spawn2, spawnSync } from "node:child_process";
import { win32 as win326 } from "node:path";

// src/git/flags.ts
import { isAbsolute, posix as posix4, win32 as win325 } from "node:path";

// src/git/env.ts
var FORCED_ENV = Object.freeze({
  LC_ALL: "C",
  LANGUAGE: "",
  GIT_TERMINAL_PROMPT: "0",
  GCM_INTERACTIVE: "never",
  SSH_ASKPASS_REQUIRE: "never",
  GIT_OPTIONAL_LOCKS: "0"
});
var BASE_ALLOW_NAMES = ["PATH", "SYSTEMROOT", "COMSPEC", "USERPROFILE", "HOME", "TEMP", "TMP", "TMPDIR", "LANG"];
var BASE_ALLOW_PREFIXES = ["LC_"];
var TRANSPORT_ALLOW_NAMES = [
  "APPDATA",
  "LOCALAPPDATA",
  "PROGRAMDATA",
  "PROGRAMFILES",
  "HOMEDRIVE",
  "HOMEPATH",
  "PATHEXT",
  "WINDIR",
  "SYSTEMDRIVE",
  "DBUS_SESSION_BUS_ADDRESS",
  "SSH_AUTH_SOCK",
  "SSH_AGENT_PID",
  "HTTP_PROXY",
  "HTTPS_PROXY",
  "NO_PROXY",
  "ALL_PROXY",
  "GIT_SSH_COMMAND",
  "GIT_SSH",
  "GIT_SSH_VARIANT",
  "GIT_CONFIG_GLOBAL",
  "GIT_CONFIG_SYSTEM",
  "GIT_CONFIG_NOSYSTEM"
];
var TRANSPORT_ALLOW_PREFIXES = ["XDG_", "GCM_"];
var NEVER_NAMES = [
  "NODE_OPTIONS",
  "NODE_PATH",
  "SSH_ASKPASS",
  "GIT_ASKPASS",
  "GIT_DIR",
  "GIT_WORK_TREE",
  "GIT_INDEX_FILE",
  "GIT_OBJECT_DIRECTORY",
  "GIT_ALTERNATE_OBJECT_DIRECTORIES",
  "GIT_COMMON_DIR",
  "GIT_NAMESPACE",
  "GIT_CONFIG_PARAMETERS",
  "GIT_CONFIG_COUNT",
  "GIT_EXEC_PATH",
  "GIT_EXTERNAL_DIFF",
  "GIT_EDITOR",
  "GIT_ATTR_SOURCE",
  "GIT_REPLACE_REF_BASE",
  "GIT_NO_REPLACE_OBJECTS",
  "GIT_SHALLOW_FILE",
  "GIT_CONFIG",
  // Ruling P2-GRAFTS: buildGitInvocation sets its own GIT_GRAFT_FILE (a path that never exists).
  "GIT_GRAFT_FILE"
];
var NEVER_PREFIXES = [
  "CLAUDE_",
  "ELECTRON_",
  "VSCODE_",
  "GIT_CONFIG_KEY_",
  "GIT_CONFIG_VALUE_",
  "GIT_TRACE",
  "GIT_AUTHOR_",
  "GIT_COMMITTER_"
];
var ALLOW_NAMES = /* @__PURE__ */ new Set([...BASE_ALLOW_NAMES, ...TRANSPORT_ALLOW_NAMES]);
var ALLOW_PREFIXES = [...BASE_ALLOW_PREFIXES, ...TRANSPORT_ALLOW_PREFIXES];
var NEVER = new Set(NEVER_NAMES);
var FORCED_UPPER = new Set(Object.keys(FORCED_ENV).map((k) => k.toUpperCase()));
function isNever(upper) {
  return NEVER.has(upper) || NEVER_PREFIXES.some((p) => upper.startsWith(p));
}
function isNeverName(name) {
  return isNever(name.toUpperCase());
}

// src/git/flags.ts
var GLOBAL_PREFIX = Object.freeze(["--no-replace-objects"]);
function noGraftsFile(hooksPath) {
  return `${hooksPath}/.no-grafts`;
}
var MERGE_FLAGS = Object.freeze([
  "-c",
  "merge.renormalize=false",
  "-c",
  "merge.renames=true",
  "-c",
  "merge.directoryRenames=false"
]);
var DIFF_FAMILY = /* @__PURE__ */ new Set(["diff", "diff-tree", "diff-index", "diff-files", "log", "show", "blame"]);
var CLASSES = /* @__PURE__ */ new Set(["local", "network", "attr", "refupdate"]);
var MERGE_COMMANDS = /* @__PURE__ */ new Set(["merge-tree", "merge-file"]);
var DIFF_FLAGS = ["--no-ext-diff", "--no-textconv"];
var FETCH_FLAGS = ["--no-write-fetch-head", "--no-auto-maintenance", "--no-tags", "--no-recurse-submodules"];
var SSH_BATCH_OPTIONS = "-o BatchMode=yes -o ConnectTimeout=10 -o ServerAliveInterval=5 -o ServerAliveCountMax=3";
var PLINK_BATCH_OPTION = "-batch";
var OID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
var FORCED_UPPER2 = new Set(Object.keys(FORCED_ENV).map((k) => k.toUpperCase()));
function fail(message) {
  throw new Error(`buildGitInvocation: ${message}`);
}
function checkConfigValue(what, value) {
  if (value.length === 0 || /[\0\r\n]/.test(value)) fail(`invalid ${what} ${JSON.stringify(value)}`);
}
var FORCED_KEYS = /* @__PURE__ */ new Set([
  "core.hookspath",
  "core.fsmonitor",
  "core.quotepath",
  "core.safecrlf",
  "core.splitindex",
  "commit.gpgsign",
  "tag.gpgsign",
  "gc.auto",
  "maintenance.auto",
  "fetch.fsckobjects",
  "transfer.fsckobjects",
  "protocol.ext.allow",
  "core.askpass",
  "submodule.recurse",
  "core.longpaths",
  "attr.tree",
  "core.logallrefupdates",
  "core.fsync",
  "core.fsyncmethod",
  "http.lowspeedlimit",
  "http.lowspeedtime",
  "i18n.commitencoding",
  "i18n.logoutputencoding",
  "push.pushoption",
  "push.gpgsign",
  "push.followtags",
  "push.recursesubmodules",
  ...MERGE_FLAGS.filter((_, i) => i % 2 === 1).map((kv) => kv.slice(0, kv.indexOf("=")).toLowerCase())
]);
function isForcedKey(key) {
  const k = key.toLowerCase();
  return FORCED_KEYS.has(k) || k.startsWith("filter.") && k.endsWith(".required");
}
function checkAbsolute(what, value) {
  checkConfigValue(what, value);
  if (!isAbsolute(value)) fail(`${what} must be absolute, got ${JSON.stringify(value)}`);
}
function checkDriverName(d) {
  if (d.length === 0 || /[=\s\0]/.test(d)) fail(`invalid filter driver name ${JSON.stringify(d)}`);
}
function checkIdentField(what, value) {
  if (value.trim().length === 0 || /[\0\r\n<>]/.test(value)) fail(`invalid identity ${what} ${JSON.stringify(value)}`);
}
function setEnv(env, name, value) {
  const upper = name.toUpperCase();
  for (const k of Object.keys(env)) {
    if (k !== name && k.toUpperCase() === upper) delete env[k];
  }
  env[name] = value;
}
function dropBlank(env, name) {
  const upper = name.toUpperCase();
  for (const k of Object.keys(env)) {
    if (k.toUpperCase() === upper && (env[k] ?? "").trim() === "") delete env[k];
  }
}
function getEnv(env, name) {
  const exact = env[name];
  if (exact !== void 0) return exact;
  const upper = name.toUpperCase();
  for (const k of Object.keys(env)) {
    if (k.toUpperCase() === upper) return env[k];
  }
  return void 0;
}
function shQuote(s) {
  return `'${s.replace(/'/g, `'\\''`)}'`;
}
function firstWord(cmd) {
  let i = 0;
  while (i < cmd.length && /\s/.test(cmd.charAt(i))) i++;
  let word = "";
  let quote = "";
  for (; i < cmd.length; i++) {
    const ch = cmd.charAt(i);
    if (quote !== "") {
      if (ch === quote) quote = "";
      else word += ch;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (/\s/.test(ch)) break;
    word += ch;
  }
  return word;
}
function programBase(program) {
  const parts = program.split(/[\\/]/);
  return (parts[parts.length - 1] ?? "").toLowerCase().replace(/\.exe$/, "");
}
function sshVariant(setting, program) {
  const v = (setting ?? "").trim().toLowerCase();
  if (v === "ssh") return "ssh";
  if (v === "plink" || v === "putty" || v === "tortoiseplink") return "plink";
  if (v === "simple") return "simple";
  const b = programBase(program);
  if (b === "ssh") return "ssh";
  if (b === "plink" || b === "tortoiseplink") return "plink";
  return "unknown";
}
function isSet(v) {
  return v !== void 0 && v.trim() !== "";
}
function batchSshCommand(env, configCommand) {
  const command = getEnv(env, "GIT_SSH_COMMAND");
  const program = getEnv(env, "GIT_SSH");
  let line;
  let prog;
  if (isSet(command)) {
    line = command.replace(/\s+$/, "");
    prog = firstWord(command);
  } else if (isSet(configCommand)) {
    line = configCommand.replace(/\s+$/, "");
    prog = firstWord(configCommand);
  } else if (isSet(program)) {
    line = shQuote(program);
    prog = program;
  } else {
    line = "ssh";
    prog = "ssh";
  }
  const variant = sshVariant(getEnv(env, "GIT_SSH_VARIANT"), prog);
  if (variant === "ssh") return `${line} ${SSH_BATCH_OPTIONS}`;
  if (variant === "plink") return `${line} ${PLINK_BATCH_OPTION}`;
  return null;
}
function buildEnv(opts, base) {
  const env = {};
  for (const [name, value] of Object.entries(base.daemonEnv)) {
    if (!isNeverName(name)) env[name] = value;
  }
  if (opts.extraEnv !== void 0) {
    for (const name of Object.keys(opts.extraEnv).sort()) {
      const value = opts.extraEnv[name];
      if (value === void 0 || FORCED_UPPER2.has(name.toUpperCase()) || isNeverName(name)) continue;
      setEnv(env, name, value);
    }
  }
  if (opts.indexFile !== void 0) {
    checkAbsolute("indexFile", opts.indexFile);
    setEnv(env, "GIT_INDEX_FILE", opts.indexFile);
  }
  if (opts.literalPathspecs === true) setEnv(env, "GIT_LITERAL_PATHSPECS", "1");
  setEnv(env, "GIT_GRAFT_FILE", noGraftsFile(base.hooksPath));
  if (opts.identity !== void 0) {
    checkIdentField("name", opts.identity.name);
    checkIdentField("email", opts.identity.email);
    setEnv(env, "GIT_AUTHOR_NAME", opts.identity.name);
    setEnv(env, "GIT_AUTHOR_EMAIL", opts.identity.email);
    setEnv(env, "GIT_COMMITTER_NAME", opts.identity.name);
    setEnv(env, "GIT_COMMITTER_EMAIL", opts.identity.email);
    setEnv(env, "TZ", "UTC0");
  }
  if (base.testBuild && opts.wallMsForDates !== void 0) {
    const ms = opts.wallMsForDates;
    if (!Number.isFinite(ms) || ms < 0) {
      throw new RangeError(`buildGitInvocation: invalid wallMsForDates ${String(ms)}`);
    }
    const date = `@${Math.floor(ms / 1e3)} +0000`;
    setEnv(env, "GIT_AUTHOR_DATE", date);
    setEnv(env, "GIT_COMMITTER_DATE", date);
  }
  if (opts.class === "network") {
    dropBlank(env, "GIT_SSH_COMMAND");
    dropBlank(env, "GIT_SSH");
    const ssh = batchSshCommand(env, base.sshCommand);
    if (ssh !== null) setEnv(env, "GIT_SSH_COMMAND", ssh);
  }
  for (const [name, value] of Object.entries(FORCED_ENV)) setEnv(env, name, value);
  const sorted = {};
  for (const k of Object.keys(env).sort()) {
    const v = env[k];
    if (v !== void 0) sorted[k] = v;
  }
  return sorted;
}
function buildGitInvocation(args, opts, base) {
  const sub = args[0];
  if (sub === void 0 || sub.length === 0 || sub.startsWith("-")) {
    fail(`args[0] must be a git subcommand, got ${JSON.stringify(sub)}`);
  }
  if (!CLASSES.has(opts.class)) fail(`unknown class ${JSON.stringify(opts.class)}`);
  checkConfigValue("hooksPath", base.hooksPath);
  if (!(base.platform === "win32" ? win325 : posix4).isAbsolute(base.hooksPath)) fail(`hooksPath must be absolute, got ${JSON.stringify(base.hooksPath)}`);
  if (base.sshCommand !== void 0 && /[\0\r\n]/.test(base.sshCommand)) {
    fail(`invalid sshCommand ${JSON.stringify(base.sshCommand)}`);
  }
  if (opts.gitDir !== void 0) checkAbsolute("gitDir", opts.gitDir);
  if (opts.workTree !== void 0) checkAbsolute("workTree", opts.workTree);
  const pre = [...GLOBAL_PREFIX];
  if (opts.gitDir !== void 0) pre.push(`--git-dir=${opts.gitDir}`);
  if (opts.workTree !== void 0) pre.push(`--work-tree=${opts.workTree}`);
  const c = (kv) => {
    pre.push("-c", kv);
  };
  c(`core.hooksPath=${base.hooksPath}`);
  c(`core.fsmonitor=${opts.fsmonitor === true ? "true" : "false"}`);
  c("core.quotepath=off");
  c("core.safecrlf=false");
  c("core.splitIndex=false");
  c("commit.gpgSign=false");
  c("tag.gpgSign=false");
  c("gc.auto=0");
  c("maintenance.auto=false");
  c("fetch.fsckObjects=true");
  c("transfer.fsckObjects=true");
  c("protocol.ext.allow=never");
  c("core.askPass=");
  c("submodule.recurse=false");
  c("i18n.commitEncoding=UTF-8");
  c("i18n.logOutputEncoding=UTF-8");
  if (base.platform === "win32") c("core.longpaths=true");
  const drivers = /* @__PURE__ */ new Set(["lfs"]);
  for (const d of opts.filterDrivers ?? []) {
    checkDriverName(d);
    drivers.add(d);
  }
  for (const d of [...drivers].sort()) c(`filter.${d}.required=true`);
  if (opts.attrTree !== void 0) {
    if (!OID.test(opts.attrTree)) fail(`attrTree must be a 40- or 64-hex oid, got ${JSON.stringify(opts.attrTree)}`);
    c(`attr.tree=${opts.attrTree}`);
  }
  if (opts.class === "refupdate") {
    c("core.logAllRefUpdates=always");
    c("core.fsync=committed,reference,index");
    c("core.fsyncMethod=batch");
  } else if (sub === "fetch") {
    c("core.logAllRefUpdates=always");
  }
  if (sub === "push") {
    c("push.pushOption=");
    c("push.gpgSign=false");
    c("push.followTags=false");
    c("push.recurseSubmodules=no");
  }
  if (opts.class === "network") {
    c("http.lowSpeedLimit=1000");
    c("http.lowSpeedTime=10");
  }
  if (opts.config !== void 0) {
    for (const key of Object.keys(opts.config).sort()) {
      const value = opts.config[key];
      if (key.length === 0 || /[=\s\0]/.test(key) || !key.includes(".")) fail(`invalid config key ${JSON.stringify(key)}`);
      if (/[\0\r\n]/.test(value)) fail(`invalid config value for ${key}`);
      if (isForcedKey(key)) fail(`config key ${JSON.stringify(key)} is forced by the runner`);
      pre.push("-c", `${key}=${value}`);
    }
  }
  if (MERGE_COMMANDS.has(sub)) pre.push(...MERGE_FLAGS);
  const post = [];
  if (DIFF_FAMILY.has(sub)) post.push(...DIFF_FLAGS);
  if (sub === "fetch") post.push(...FETCH_FLAGS);
  return {
    argv: [...pre, sub, ...post, ...args.slice(1)],
    env: buildEnv(opts, base)
  };
}

// src/git/runner.ts
var WATCHDOG = { fetch: 45e3, push: 9e4, readHash: 12e4 };
var NEVER_KILLED = /* @__PURE__ */ new Set(["update-ref", "update-index", "commit-tree", "read-tree"]);
var CLOSE_GRACE_MS = 5e3;
var DRAIN_TURNS_MAX = 64;
function subcommandOf(args) {
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "-c" || a === "-C") {
      i++;
      continue;
    }
    if (a.startsWith("-")) continue;
    return a;
  }
  return void 0;
}
function watchdogMs(args, cls) {
  const sub = subcommandOf(args);
  if (sub === void 0 || NEVER_KILLED.has(sub)) return null;
  if (sub === "push") return WATCHDOG.push;
  if (sub === "fetch") return WATCHDOG.fetch;
  if (cls === "network") return WATCHDOG.fetch;
  if (sub === "add" || sub === "hash-object") return WATCHDOG.readHash;
  if (sub === "cat-file" && args.includes("--filters")) return WATCHDOG.readHash;
  return null;
}
function systemRootOf(env) {
  let root = null;
  for (const [k, v] of Object.entries(env)) {
    if (k.toUpperCase() !== "SYSTEMROOT") continue;
    if (!/^[A-Za-z]:[\\/]/.test(v) || !win326.isAbsolute(v) || root !== null && v !== root) return null;
    root = v;
  }
  return root;
}
var TASKKILL_TIMEOUT_MS = 1e4;
function killTree(child, deps, systemRoot2) {
  const pid = child.pid;
  if (pid === void 0 || child.exitCode !== null || child.signalCode !== null) return;
  const killGit = () => {
    try {
      child.kill("SIGKILL");
    } catch {
    }
  };
  if (process.platform === "win32") {
    const testCmd = deps.winKillCommand?.(pid);
    if (testCmd === void 0 && systemRoot2 === null) {
      killGit();
      return;
    }
    const cmd = testCmd ?? { file: win326.join(systemRoot2, "System32", "taskkill.exe"), args: ["/PID", String(pid), "/T", "/F"] };
    const r = spawnSync(cmd.file, cmd.args, {
      ...systemRoot2 !== null ? { cwd: systemRoot2 } : {},
      shell: false,
      stdio: "ignore",
      windowsHide: true,
      timeout: TASKKILL_TIMEOUT_MS
    });
    if (r.error !== void 0 || r.status !== 0) killGit();
    return;
  }
  try {
    process.kill(-pid, "SIGKILL");
  } catch {
    try {
      child.kill("SIGKILL");
    } catch {
    }
  }
}
function createGitRunner(deps) {
  const platform = deps.platform ?? process.platform;
  const gitPath = deps.gitPath ?? "git";
  const systemRoot2 = systemRootOf(deps.daemonEnv);
  const base = {
    hooksPath: deps.hooksPath,
    platform,
    daemonEnv: deps.daemonEnv,
    testBuild: deps.testBuild ?? false,
    ...deps.sshCommand !== void 0 ? { sshCommand: deps.sshCommand } : {}
  };
  return {
    run(args, opts) {
      const inv = buildGitInvocation(args, opts, base);
      const sub = subcommandOf(args);
      const neverKilled = sub !== void 0 && NEVER_KILLED.has(sub);
      const limit = neverKilled ? null : deps.watchdogOverrideMs ?? watchdogMs(args, opts.class);
      const signal = neverKilled ? void 0 : opts.abort;
      const started = deps.clock.monoMs();
      return new Promise((resolve) => {
        const out = [];
        const err = [];
        let killed = false;
        let aborted = false;
        let settled = false;
        let exited = false;
        let child;
        let timer;
        let grace;
        const onAbort = () => {
          if (settled || exited || child === void 0) return;
          aborted = true;
          killTree(child, deps, systemRoot2);
        };
        const finish = (code, extraErr) => {
          if (settled) return;
          settled = true;
          if (timer) clearTimeout(timer);
          if (grace) clearTimeout(grace);
          signal?.removeEventListener("abort", onAbort);
          if (extraErr !== void 0) err.push(Buffer.from(extraErr, "utf8"));
          resolve({
            code,
            stdout: Buffer.concat(out),
            stderr: Buffer.concat(err),
            killedByWatchdog: killed,
            aborted,
            durationMs: deps.clock.monoMs() - started
          });
        };
        if (signal?.aborted === true) {
          aborted = true;
          finish(-1);
          return;
        }
        let proc;
        try {
          proc = spawn2(gitPath, inv.argv, {
            cwd: opts.cwd,
            env: inv.env,
            stdio: [opts.stdin ? "pipe" : "ignore", "pipe", "pipe"],
            windowsHide: true,
            // POSIX: own process group, so kill(-pid) reaches grandchildren.
            detached: process.platform !== "win32"
          });
        } catch (e) {
          finish(-1, `spawn failed: ${e.message}`);
          return;
        }
        child = proc;
        let chunks = 0;
        proc.stdout.on("data", (b) => {
          chunks++;
          out.push(b);
        });
        proc.stderr.on("data", (b) => {
          chunks++;
          err.push(b);
        });
        proc.on("error", (e) => finish(-1, `spawn failed: ${e.message}`));
        let exitCode = null;
        const drain = (seen, turns) => {
          setImmediate(() => {
            if (settled) return;
            if (chunks !== seen && turns < DRAIN_TURNS_MAX) {
              drain(chunks, turns + 1);
              return;
            }
            proc.stdout?.destroy();
            proc.stderr?.destroy();
            finish(exitCode ?? -1);
          });
        };
        proc.on("exit", (code) => {
          exited = true;
          exitCode = code;
          grace = setTimeout(() => drain(chunks, 0), CLOSE_GRACE_MS);
        });
        proc.on("close", (code) => finish(code ?? exitCode ?? -1));
        if (opts.stdin && proc.stdin) {
          proc.stdin.on("error", () => {
          });
          proc.stdin.end(opts.stdin);
        }
        if (limit !== null) {
          timer = setTimeout(() => {
            if (exited) return;
            killed = true;
            killTree(proc, deps, systemRoot2);
          }, limit);
        }
        signal?.addEventListener("abort", onAbort, { once: true });
      });
    }
  };
}

// src/viz/source/vizGitArgv.ts
var OID_RE2 = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
var REF_RE = /^refs\/cowork-remote\/[^\s]+\/board$/;
var N_RE = /^(0|[1-9][0-9]{0,9})$/;
var FOR_EACH_REF_FORMAT = "--format=%(objectname) %(refname)";
var REMOTE_NAMESPACE = "refs/cowork-remote/";
function vizGitArgvOk(args, placeholder) {
  if (!Array.isArray(args) || !args.every((a) => typeof a === "string")) return false;
  const stands = (v) => placeholder !== void 0 && v === placeholder;
  const is = (i, token) => args[i] === token && !stands(token);
  const slot = (i, re) => {
    const v = args[i];
    return v !== void 0 && (stands(v) || re.test(v));
  };
  const counted = (i, flag) => {
    const v = args[i];
    if (v === void 0 || stands(v) || !v.startsWith(flag)) return false;
    const n = v.slice(flag.length);
    return stands(n) || N_RE.test(n);
  };
  switch (args.length > 0 && !stands(args[0]) ? args[0] : "") {
    case "version":
      return args.length === 1;
    case "rev-parse":
      return args.length === 4 && is(1, "--verify") && is(2, "-q") && slot(3, REF_RE);
    case "for-each-ref":
      return args.length === 3 && is(1, FOR_EACH_REF_FORMAT) && is(2, REMOTE_NAMESPACE);
    case "rev-list":
      if (!is(1, "--first-parent")) return false;
      if (args.length === 4) return (is(2, "--count") || counted(2, "--max-count=")) && slot(3, OID_RE2);
      return args.length === 5 && counted(2, "--skip=") && counted(3, "--max-count=") && slot(4, OID_RE2);
    case "cat-file":
      return args.length === 2 && (is(1, "--batch-check") || is(1, "--batch"));
    default:
      return false;
  }
}

// src/viz/source/vizGit.ts
var VIZ_GIT_CONFIG = Object.freeze({
  "protocol.allow": "never",
  "protocol.file.allow": "never",
  "protocol.git.allow": "never",
  "protocol.http.allow": "never",
  "protocol.https.allow": "never",
  "protocol.ssh.allow": "never"
});
var VIZ_GIT_ENV = Object.freeze({ GIT_NO_LAZY_FETCH: "1" });
var VIZ_GIT_WATCHDOG_MS = 12e4;
var VizGitRefused = class extends Error {
  constructor(args) {
    super(`VizGit: git argv outside the viewer allowlist ${JSON.stringify(args).slice(0, 200)}`);
    this.name = "VizGitRefused";
  }
};
var REMOTE_NAMESPACE2 = "refs/cowork-remote/";
function absolutePath(p) {
  if (typeof p !== "string") return false;
  if (process.platform === "win32") return /^[A-Za-z]:[\\/]/.test(p) || /^[\\/]{2}[^\\/]+[\\/]+[^\\/]/.test(p);
  return isAbsolute2(p);
}
function vizEnv(env) {
  const forced = new Set(Object.keys(VIZ_GIT_ENV).map((k) => k.toUpperCase()));
  const out = {};
  for (const [k, v] of Object.entries(env)) if (!forced.has(k.toUpperCase())) out[k] = v;
  return { ...out, ...VIZ_GIT_ENV };
}
function vizGitRunner(o) {
  if (!absolutePath(o.gitPath)) throw new Error(`vizGitRunner: the git path must be absolute, got ${JSON.stringify(o.gitPath)}`);
  if (!absolutePath(o.dataDir)) throw new Error("vizGitRunner: the data directory must be absolute");
  return createGitRunner({
    clock: o.clock,
    hooksPath: join3(o.dataDir, "viz-no-hooks"),
    daemonEnv: vizEnv(o.env),
    gitPath: o.gitPath,
    watchdogOverrideMs: VIZ_GIT_WATCHDOG_MS
  });
}
function abortingRunner(runner, signal) {
  return { run: (args, opts) => runner.run(args, { ...opts, abort: signal }) };
}
function createVizGit(o) {
  if (!absolutePath(o.gitDir)) throw new Error("createVizGit: the git dir must be absolute");
  if (!absolutePath(o.dataDir)) throw new Error("createVizGit: the data directory must be absolute");
  const { runner, gitDir, dataDir } = o;
  const call = async (args, stdin, okCodes = [0]) => {
    if (!vizGitArgvOk(args)) throw new VizGitRefused(args);
    const r = await runner.run(args, { class: "local", cwd: dataDir, gitDir, config: VIZ_GIT_CONFIG, ...stdin === null ? {} : { stdin } });
    if (r.killedByWatchdog || r.aborted) {
      const why = r.aborted ? "(aborted: the viewer is stopping)" : "(killed by the watchdog)";
      throw new GitCommandError(args, r.code, Buffer.concat([r.stderr, Buffer.from(`${r.stderr.length > 0 ? "\n" : ""}${why}`, "utf8")]));
    }
    if (!okCodes.includes(r.code)) throw new GitCommandError(args, r.code, r.stderr);
    return r;
  };
  const lines = (r) => r.stdout.toString("utf8").split("\n").filter((l) => l.length > 0);
  return {
    gitDir,
    run: (args, opts) => call(args, opts.stdin),
    async version() {
      return parseGitVersion((await call(["version"], null)).stdout.toString("utf8"));
    },
    async revParse(ref) {
      const r = await call(["rev-parse", "--verify", "-q", ref], null, [0, 1]);
      return r.code === 0 ? parseOid(r.stdout.toString("utf8")) : null;
    },
    async remoteRefs() {
      const r = await call(["for-each-ref", "--format=%(objectname) %(refname)", "refs/cowork-remote/"], null);
      const out = [];
      for (const line of lines(r)) {
        const sp = line.indexOf(" ");
        const ref = line.slice(sp + 1);
        if (sp > 0 && ref.startsWith(REMOTE_NAMESPACE2)) out.push({ ref, oid: parseOid(line.slice(0, sp)) });
      }
      return out;
    },
    async chainCount(tip) {
      const text = (await call(["rev-list", "--first-parent", "--count", tip], null)).stdout.toString("utf8").trim();
      const n = Number(text);
      if (!/^[0-9]+$/.test(text) || !Number.isSafeInteger(n)) throw new Error(`rev-list --count: unexpected output ${JSON.stringify(text.slice(0, 40))}`);
      return n;
    },
    async chain(tip, skip, max) {
      return lines(await call(["rev-list", "--first-parent", `--skip=${skip}`, `--max-count=${max}`, tip], null)).map((l) => parseOid(l));
    }
  };
}

// src/viz/main.ts
var IDLE_MS = 6e5;
var LIFETIME_MS = 864e5;
var PLUGIN_CHECK_MS = 3e4;
var ROOM_INITS_MAX = 4;
var LIFE_CHECK_MS = 1e3;
var SALT_BYTES = 32;
var LOG_DIR2 = "log";
var HEX64 = /^[0-9a-f]{64}$/;
var START_FAILED = Object.freeze({ refuse: "RF_VIZ_START_FAILED" });
function absolutePath2(p) {
  if (p.length === 0 || isUncOrDevice(p)) return false;
  return process.platform === "win32" ? /^[A-Za-z]:[\\/]/.test(p) : p.startsWith("/");
}
function parseServeArgv(argv2) {
  if (argv2[0] !== "serve") return null;
  let dataDir = null;
  let lang = null;
  let sha2562 = null;
  let git = null;
  let demo = null;
  const repos = [];
  for (let i = 1; i < argv2.length; i++) {
    const flag = argv2[i];
    if (flag === "--demo" || flag.startsWith("--demo=")) {
      if (demo !== null) return null;
      if (flag === "--demo") {
        demo = true;
      } else {
        const p = flag.slice("--demo=".length);
        if (!absolutePath2(p)) return null;
        demo = p;
      }
      continue;
    }
    const value = argv2[i + 1];
    if (value === void 0) return null;
    i++;
    switch (flag) {
      case "--data-dir":
        if (dataDir !== null || !absolutePath2(value)) return null;
        dataDir = value;
        break;
      case "--lang":
        if (lang !== null || !LANGS.includes(value)) return null;
        lang = value;
        break;
      case "--sha256":
        if (sha2562 !== null || !HEX64.test(value)) return null;
        sha2562 = value;
        break;
      case "--git":
        if (git !== null || !absolutePath2(value)) return null;
        git = value;
        break;
      case "--repo":
        if (!absolutePath2(value)) return null;
        repos.push(value);
        break;
      default:
        return null;
    }
  }
  if (dataDir === null || lang === null || sha2562 === null) return null;
  if (git !== null !== repos.length > 0) return null;
  if (demo !== null && repos.length > 0) return null;
  return { dataDir, lang, sha256: sha2562, repos, demo, git };
}
async function fileHash(fs, path2) {
  try {
    return createHash7("sha256").update(await fs.readFile(path2)).digest("hex");
  } catch {
    return null;
  }
}
var ViewerHub = class extends StreamHub {
  constructor(clock, closed) {
    super(clock);
    this.closed = closed;
  }
  attach(out, lastEventId) {
    super.attach(out, lastEventId);
    out.onClose(() => this.closed());
  }
};
function demoRooms(buf, salt, storeDeps) {
  const captionCodes = new Set(DEMO_CAPTION_CODES.filter((c) => EN_VIZ[c] !== void 0));
  const parsed = parseDemoLog(buf, captionCodes);
  if ("line" in parsed) return { refuse: "RF_VIZ_DEMO_INVALID", line: parsed.line };
  const ids = new Map(parsed.rooms.map((r) => [r.room, demoRoomId(salt, r.room)]));
  const stores = parsed.rooms.map((r) => {
    const spec = { id: ids.get(r.room), kind: "demo", label: r.name, branch: r.branch, gitDir: null, boardRef: null, canonicalRoot: null };
    return new RoomStore(spec, new DemoRoomSource(r, parsed.commits.get(r.room) ?? []), storeDeps);
  });
  const captions = parsed.captions.flatMap((c) => {
    const id = ids.get(c.room);
    return id === void 0 ? [] : [{ ...c, room: id }];
  });
  return { stores, inits: stores.map((s) => () => s.init()), captions, demo: true };
}
async function startViewer(a, d) {
  const { clock, fs } = d;
  const path2 = d.platform === "win32" ? win327 : posix5;
  const verdict = await verifyDataDir(a.dataDir, { fs, probe: d.ownerProbe, platform: d.platform, create: false });
  if (!verdict.ok) return START_FAILED;
  const tokens = new TokenAuthority(d.random, clock);
  const logDir = path2.join(a.dataDir, LOG_DIR2);
  let log;
  try {
    await cleanupVizLogs(fs, clock, logDir);
    log = await openVizLog({ fs, clock, dir: logDir, instance: tokens.instance });
  } catch {
    return START_FAILED;
  }
  const refuse4 = async (r) => {
    try {
      log.write(r.refuse, r.line === void 0 ? void 0 : { line: r.line });
    } catch {
    }
    await log.flush();
    return r;
  };
  if (await fileHash(fs, d.selfPath) !== a.sha256) return refuse4(START_FAILED);
  const storeDeps = { clock, fs, reader: d.reader, log, viewerVersion: d.viewerVersion, machineMonoMs: () => d.machineMonoMs() };
  const salt = d.random.bytes(SALT_BYTES);
  const abort = new AbortController();
  let rooms;
  if (d.stores !== void 0) {
    const stores = [...d.stores];
    rooms = {
      stores,
      captions: [],
      demo: a.demo !== null,
      inits: stores.map((s) => () => typeof s.init === "function" ? s.init() : s.ready)
    };
  } else if (a.demo !== null) {
    let buf;
    if (a.demo === true) {
      const bundled = Buffer.from(d.assets.bundledDemo, "utf8");
      buf = bundled.length <= BUNDLED_DEMO_MAX_BYTES ? bundled : { line: 0 };
    } else {
      buf = await readDemoFile(a.demo, d.reader);
    }
    if (!Buffer.isBuffer(buf)) return refuse4({ refuse: "RF_VIZ_DEMO_INVALID", line: 0 });
    const r = demoRooms(buf, salt, storeDeps);
    if ("refuse" in r) return refuse4(r);
    rooms = r;
  } else {
    if (a.repos.length === 0 || a.git === null) return refuse4({ refuse: "RF_VIZ_NO_ROOMS" });
    const o = { clock, dataDir: a.dataDir, env: d.env, gitPath: a.git };
    let runner;
    try {
      runner = abortingRunner(d.gitRunner !== void 0 ? d.gitRunner(o) : vizGitRunner(o), abort.signal);
    } catch {
      return refuse4({ refuse: "START_TOOL_VERSION" });
    }
    try {
      if (!meetsFloor(await createVizGit({ runner, gitDir: a.dataDir, dataDir: a.dataDir }).version())) return refuse4({ refuse: "START_TOOL_VERSION" });
    } catch {
      return refuse4({ refuse: "START_TOOL_VERSION" });
    }
    let found;
    try {
      found = await discoverRooms(a.repos, {
        fs,
        reader: d.reader,
        git: (gitDir) => createVizGit({ runner, gitDir, dataDir: a.dataDir }),
        salt,
        platform: d.platform,
        probe: realRootProbe
      });
    } catch {
      return refuse4({ refuse: "RF_VIZ_REPO_NOT_LIVE" });
    }
    if ("refuse" in found) return refuse4({ refuse: found.refuse });
    const stores = found.rooms.map((spec) => new RoomStore(spec, new GitRoomSource(spec, createVizGit({ runner, gitDir: spec.gitDir, dataDir: a.dataDir }), { fs, clock }), storeDeps));
    rooms = { stores, inits: stores.map((s) => () => s.init()), captions: [], demo: false };
  }
  const start = anchorNow(clock);
  let idle = start;
  const activity = () => {
    idle = anchorNow(clock);
  };
  const hub = new ViewerHub(clock, activity);
  const handles = createHandleTable();
  const api = createWorldApi({ stores: rooms.stores, handles, hub, clock, demo: rooms.demo, captions: rooms.captions });
  let stop = async () => {
  };
  const bound = await createServer({
    clock,
    log,
    hub,
    tokens,
    api,
    assets: { appJs: d.assets.appJs, appCss: d.assets.appCss },
    onActivity: activity,
    onLaunchReused: () => {
      void stop("VIZ_EXIT_LAUNCH_REUSED");
    }
  });
  if ("refuse" in bound) {
    abort.abort();
    return refuse4({ refuse: bound.refuse });
  }
  const server = bound;
  let stopping = null;
  let stopPoll = null;
  let lifeTimer = null;
  let markExited = () => {
  };
  const exited = new Promise((resolve) => {
    markExited = resolve;
  });
  stop = (reason) => {
    stopping ??= (async () => {
      lifeTimer?.cancel();
      lifeTimer = null;
      try {
        log.write(reason);
      } catch {
      }
      hub.close();
      abort.abort();
      await stopPoll?.();
      await server.close();
      await log.flush();
      markExited(reason);
    })();
    return stopping;
  };
  setImmediate(() => {
    if (stopping !== null) return;
    let next = 0;
    const worker = async () => {
      while (stopping === null && next < rooms.inits.length) {
        const init = rooms.inits[next];
        next += 1;
        try {
          await init();
        } catch {
        }
      }
    };
    for (let i = 0; i < Math.min(ROOM_INITS_MAX, rooms.inits.length); i++) void worker();
    stopPoll = startPoll(rooms.stores, pollSinkFor(api, hub, handles, clock, log), clock);
  });
  let pluginAt = start;
  const due = async () => {
    if (hub.open() > 0) activity();
    if (!tokens.redeemed() && tokens.launchExpired()) return "VIZ_EXIT_LAUNCH_UNUSED";
    if (ownStaleness(clock, start) > LIFETIME_MS) return "VIZ_EXIT_LIFETIME";
    if (ownStaleness(clock, idle) > IDLE_MS) return "VIZ_EXIT_IDLE";
    if (elapsedMono(clock, pluginAt) >= PLUGIN_CHECK_MS) {
      pluginAt = anchorNow(clock);
      if (await fileHash(fs, d.selfPath) !== a.sha256) return "VIZ_EXIT_PLUGIN_REMOVED";
    }
    return null;
  };
  const check2 = async () => {
    lifeTimer = null;
    if (stopping !== null) return;
    const reason = await due();
    if (reason !== null) await stop(reason);
    else if (stopping === null) lifeTimer = clockTimer(clock, LIFE_CHECK_MS, () => {
      void check2();
    });
  };
  lifeTimer = clockTimer(clock, LIFE_CHECK_MS, () => {
    void check2();
  });
  d.signals?.(() => {
    void stop("VIZ_EXIT_SIGNAL");
  });
  return { port: server.port, launch: tokens.launch, instance: tokens.instance, exited, stop };
}
function writeReady(value) {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve();
    };
    try {
      process.stdout.once("error", finish);
      process.stdout.write(`${JSON.stringify(value)}
`, () => {
        try {
          process.stdout.end(finish);
        } catch {
          finish();
        }
      });
    } catch {
      finish();
    }
  });
}
function realDeps(assets) {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== void 0) env[k] = v;
  return {
    fs: realFs,
    reader: realBoundedReader,
    clock: realClock,
    random: realRandom,
    ownerProbe: realOwnerProbe,
    machineMonoMs,
    env,
    platform: process.platform,
    selfPath: fileURLToPath(import.meta.url),
    assets,
    viewerVersion: PLUGIN_VERSION,
    signals: (cb) => {
      for (const sig of ["SIGTERM", "SIGINT", "SIGHUP"]) process.on(sig, () => cb(sig));
    }
  };
}
async function main(argv2, assets) {
  let code = 1;
  let written = false;
  const ready = (value) => {
    written = true;
    return writeReady(value);
  };
  try {
    registerCatalog("en", EN_VIZ);
    registerReasonCodes(REASON_CODES);
    const a = parseServeArgv(argv2);
    let r = START_FAILED;
    if (a !== null) {
      try {
        r = await startViewer(a, realDeps(assets));
      } catch {
        r = START_FAILED;
      }
    }
    if ("refuse" in r) {
      await ready(r.line === void 0 ? { v: 1, refuse: r.refuse } : { v: 1, refuse: r.refuse, line: r.line });
    } else {
      await ready({ v: 1, port: r.port, launch: r.launch });
      await r.exited;
      code = 0;
    }
  } catch {
    if (!written) await writeReady({ v: 1, refuse: START_FAILED.refuse });
    code = 1;
  }
  process.exit(code);
}

// src/entry/viz.ts
var argv = process.argv.slice(2);
if (argv[0] === "serve") {
  await main(argv, VIZ_ASSETS);
} else if (argv.includes("--version")) {
  process.stdout.write(`cowork-sync viz ${PLUGIN_VERSION}
`);
}
