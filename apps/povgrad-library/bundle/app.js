"use strict";(()=>{var _s=Object.defineProperty;var bs=(e,n)=>{for(var t in n)_s(e,t,{get:n[t],enumerable:!0})};var vn,$,Zt,ws,ke,$t,Yt,Qt,Gn,un,Fe,Jt,Zn,Wn,Vn,ks,fn={},mn=[],xs=/acit|ex(?:s|g|n|p|$)|rph|grid|ows|mnc|ntw|ine[ch]|zoo|^ord|itera/i,gn=Array.isArray;function he(e,n){
for(var t in n)e[t]=n[t];return e}function Yn(e){e&&e.parentNode&&e.parentNode.removeChild(e)}function a(e,n,t){var r,o,s,i={};for(s in n)s=="key"?r=n[s]:s=="re\
f"?o=n[s]:i[s]=n[s];if(arguments.length>2&&(i.children=arguments.length>3?vn.call(arguments,2):t),typeof e=="function"&&e.defaultProps!=null)for(s in e.defaultProps)
i[s]===void 0&&(i[s]=e.defaultProps[s]);return pn(e,i,r,o,null)}function pn(e,n,t,r,o){var s={type:e,props:n,key:t,ref:r,__k:null,__:null,__b:0,__e:null,__c:null,
constructor:void 0,__v:o??++Zt,__i:-1,__u:0};return o==null&&$.vnode!=null&&$.vnode(s),s}function ee(e){return e.children}function dn(e,n){this.props=e,this.context=n}function Ee(e,n){if(n==null)return e.__?Ee(e.__,e.__i+1):null;for(var t;n<e.__k.length;n++)
if((t=e.__k[n])!=null&&t.__e!=null)return t.__e;return typeof e.type=="function"?Ee(e):null}function Ss(e){if(e.__P&&e.__d){var n=e.__v,t=n.__e,r=[],o=[],s=he({},
n);s.__v=n.__v+1,$.vnode&&$.vnode(s),Qn(e.__P,s,n,e.__n,e.__P.namespaceURI,32&n.__u?[t]:null,r,t??Ee(n),!!(32&n.__u),o),s.__v=n.__v,s.__.__k[s.__i]=s,tr(r,s,o),
n.__e=n.__=null,s.__e!=t&&Xt(s)}}function Xt(e){if((e=e.__)!=null&&e.__c!=null)return e.__e=e.__c.base=null,e.__k.some(function(n){if(n!=null&&n.__e!=null)return e.
__e=e.__c.base=n.__e}),Xt(e)}function Gt(e){(!e.__d&&(e.__d=!0)&&ke.push(e)&&!hn.__r++||$t!=$.debounceRendering)&&(($t=$.debounceRendering)||Yt)(hn)}function hn(){
try{for(var e,n=1;ke.length;)ke.length>n&&ke.sort(Qt),e=ke.shift(),n=ke.length,Ss(e)}finally{ke.length=hn.__r=0}}function Kt(e,n,t,r,o,s,i,c,d,l,u){var m,f,p,v,
b,h,g=r&&r.__k||mn,k=n.length;for(d=Cs(t,n,g,d,k),m=0;m<k;m++)(p=t.__k[m])!=null&&(f=p.__i!=-1&&g[p.__i]||fn,p.__i=m,h=Qn(e,p,f,o,s,i,c,d,l,u),v=p.__e,p.ref&&f.
ref!=p.ref&&(f.ref&&Jn(f.ref,null,p),u.push(p.ref,p.__c||v,p)),b==null&&v!=null&&(b=v),4&p.__u?(d=er(p,d,e),f.__e&&(f.__e=null)):typeof p.type=="function"&&h!==
void 0?d=h:v&&(d=v.nextSibling),p.__u&=-7);return t.__e=b,d}function Cs(e,n,t,r,o){var s,i,c,d,l,u=t.length,m=u,f=0;for(e.__k=new Array(o),s=0;s<o;s++)(i=n[s])!=
null&&typeof i!="boolean"&&typeof i!="function"?(typeof i=="string"||typeof i=="number"||typeof i=="bigint"||i.constructor==String?i=e.__k[s]=pn(null,i,null,null,
null):gn(i)?i=e.__k[s]=pn(ee,{children:i},null,null,null):i.constructor===void 0&&i.__b>0?i=e.__k[s]=pn(i.type,i.props,i.key,i.ref?i.ref:null,i.__v):e.__k[s]=i,
d=s+f,i.__=e,i.__b=e.__b+1,c=null,(l=i.__i=Es(i,t,d,m))!=-1&&(m--,(c=t[l])&&(c.__u|=2)),c==null||c.__v==null?(l==-1&&(o>u?f--:o<u&&f++),typeof i.type!="function"&&
(i.__u|=4)):l!=d&&(l==d-1?f--:l==d+1?f++:(l>d?f--:f++,i.__u|=4))):e.__k[s]=null;if(m)for(s=0;s<u;s++)(c=t[s])!=null&&(2&c.__u)==0&&(c.__e==r&&(r=Ee(c)),ar(c,c));
return r}function er(e,n,t){var r,o;if(typeof e.type=="function"){for(r=e.__k,o=0;r&&o<r.length;o++)r[o]&&(r[o].__=e,n=er(r[o],n,t));return n}e.__e!=n&&(n&&e.type&&
!n.parentNode&&(n=Ee(e)),n=t.insertBefore(e.__e,n||null));do n=n&&n.nextSibling;while(n!=null&&n.nodeType==8);return n}function Es(e,n,t,r){var o,s,i,c=e.key,d=e.type,l=n[t],u=l!=null&&(2&l.__u)==0;if(l===null&&c==null||u&&c==l.key&&d==l.type)return t;if(r>(u?1:0)){for(o=t-1,s=t+
1;o>=0||s<n.length;)if((l=n[i=o>=0?o--:s++])!=null&&(2&l.__u)==0&&c==l.key&&d==l.type)return i}return-1}function Wt(e,n,t){n[0]=="-"?e.setProperty(n,t??""):e[n]=
t==null?"":typeof t!="number"||xs.test(n)?t:t+"px"}function cn(e,n,t,r,o){var s,i;e:if(n=="style")if(typeof t=="string")e.style.cssText=t;else{if(typeof r=="str\
ing"&&(e.style.cssText=r=""),r)for(n in r)t&&n in t||Wt(e.style,n,"");if(t)for(n in t)r&&t[n]==r[n]||Wt(e.style,n,t[n])}else if(n[0]=="o"&&n[1]=="n")s=n!=(n=n.replace(
Jt,"$1")),i=n.toLowerCase(),n=i in e||n=="onFocusOut"||n=="onFocusIn"?i.slice(2):n.slice(2),e.l||(e.l={}),e.l[n+s]=t,t?r?t[Fe]=r[Fe]:(t[Fe]=Zn,e.addEventListener(
n,s?Vn:Wn,s)):e.removeEventListener(n,s?Vn:Wn,s);else{if(o=="http://www.w3.org/2000/svg")n=n.replace(/xlink(H|:h)/,"h").replace(/sName$/,"s");else if(n!="width"&&
n!="height"&&n!="href"&&n!="list"&&n!="form"&&n!="tabIndex"&&n!="download"&&n!="rowSpan"&&n!="colSpan"&&n!="role"&&n!="popover"&&n in e)try{e[n]=t??"";break e}catch{}
typeof t=="function"||(t==null||t===!1&&n[4]!="-"?e.removeAttribute(n):e.setAttribute(n,n=="popover"&&t==1?"":t))}}function Vt(e){return function(n){if(this.l){
var t=this.l[n.type+e];if(n[un]==null)n[un]=Zn++;else if(n[un]<t[Fe])return;return t($.event?$.event(n):n)}}}function Qn(e,n,t,r,o,s,i,c,d,l){var u,m,f,p,v,b,h,
g,k,_,z,E,M,w,C,P,x=n.type;if(n.constructor!==void 0)return null;128&t.__u&&(d=!!(32&t.__u),s=[c=n.__e=t.__e]),(u=$.__b)&&u(n);e:if(typeof x=="function"){m=i.length;
try{if(k=n.props,_=x.prototype&&x.prototype.render,z=(u=x.contextType)&&r[u.__c],E=u?z?z.props.value:u.__:r,t.__c?g=(f=n.__c=t.__c).__=f.__E:(_?n.__c=f=new x(k,
E):(n.__c=f=new dn(k,E),f.constructor=x,f.render=Os),z&&z.sub(f),f.state||(f.state={}),f.__n=r,p=f.__d=!0,f.__h=[],f._sb=[]),_&&f.__s==null&&(f.__s=f.state),_&&
x.getDerivedStateFromProps!=null&&(f.__s==f.state&&(f.__s=he({},f.__s)),he(f.__s,x.getDerivedStateFromProps(k,f.__s))),v=f.props,b=f.state,f.__v=n,p)_&&x.getDerivedStateFromProps==
null&&f.componentWillMount!=null&&f.componentWillMount(),_&&f.componentDidMount!=null&&f.__h.push(f.componentDidMount);else{if(_&&x.getDerivedStateFromProps==null&&
k!==v&&f.componentWillReceiveProps!=null&&f.componentWillReceiveProps(k,E),n.__v==t.__v||!f.__e&&f.shouldComponentUpdate!=null&&f.shouldComponentUpdate(k,f.__s,
E)===!1){n.__v!=t.__v&&(f.props=k,f.state=f.__s,f.__d=!1),n.__e=t.__e,n.__k=t.__k,n.__k.some(function(L){L&&(L.__=n)}),mn.push.apply(f.__h,f._sb),f._sb=[],f.__h.
length&&i.push(f),c=Ee(t);break e}f.componentWillUpdate!=null&&f.componentWillUpdate(k,f.__s,E),_&&f.componentDidUpdate!=null&&f.__h.push(function(){f.componentDidUpdate(
v,b,h)})}if(f.context=E,f.props=k,f.__P=e,f.__e=!1,M=$.__r,w=0,_)f.state=f.__s,f.__d=!1,M&&M(n),u=f.render(f.props,f.state,f.context),mn.push.apply(f.__h,f._sb),
f._sb=[];else do f.__d=!1,M&&M(n),u=f.render(f.props,f.state,f.context),f.state=f.__s;while(f.__d&&++w<25);f.state=f.__s,f.getChildContext!=null&&(r=he(he({},r),
f.getChildContext())),_&&!p&&f.getSnapshotBeforeUpdate!=null&&(h=f.getSnapshotBeforeUpdate(v,b)),C=u!=null&&u.type===ee&&u.key==null?rr(u.props.children):u,c=Kt(
e,gn(C)?C:[C],n,t,r,o,s,i,c,d,l),f.base=n.__e,n.__u&=-161,f.__h.length&&i.push(f),g&&(f.__E=f.__=null)}catch(L){if(i.length=m,n.__v=null,d||s!=null){if(L.then){
for(n.__u|=d?160:128;c&&c.nodeType==8&&c.nextSibling;)c=c.nextSibling;s!=null&&(s[s.indexOf(c)]=null),n.__e=c}else if(s!=null)for(P=s.length;P--;)Yn(s[P])}else n.
__e=t.__e;n.__k==null&&(n.__k=t.__k||[]),L.then||nr(n),$.__e(L,n,t)}}else s==null&&n.__v==t.__v?(n.__k=t.__k,n.__e=t.__e):c=n.__e=Ms(t.__e,n,t,r,o,s,i,d,l);return(u=
$.diffed)&&u(n),128&n.__u?void 0:c}function nr(e){e&&(e.__c&&(e.__c.__e=!0),e.__k&&e.__k.some(nr))}function tr(e,n,t){for(var r=0;r<t.length;r++)Jn(t[r],t[++r],
t[++r]);$.__c&&$.__c(n,e),e.some(function(o){try{e=o.__h,o.__h=[],e.some(function(s){s.call(o)})}catch(s){$.__e(s,o.__v)}})}function rr(e){return typeof e!="obj\
ect"||e==null||e.__b>0?e:gn(e)?e.map(rr):e.constructor!==void 0?null:he({},e)}function Ms(e,n,t,r,o,s,i,c,d){var l,u,m,f,p,v,b,h=t.props||fn,g=n.props,k=n.type;
if(k=="svg"?o="http://www.w3.org/2000/svg":k=="math"?o="http://www.w3.org/1998/Math/MathML":o||(o="http://www.w3.org/1999/xhtml"),s!=null){for(l=0;l<s.length;l++)
if((p=s[l])&&"setAttribute"in p==!!k&&(k?p.localName==k:p.nodeType==3)){e=p,s[l]=null;break}}if(e==null){if(k==null)return document.createTextNode(g);e=document.
createElementNS(o,k,g.is&&g),c&&($.__m&&$.__m(n,s),c=!1),s=null}if(k==null)h===g||c&&e.data==g||(e.data=g);else{if(s=k=="textarea"&&g.defaultValue!=null?null:s&&
vn.call(e.childNodes),!c&&s!=null)for(h={},l=0;l<e.attributes.length;l++)h[(p=e.attributes[l]).name]=p.value;for(l in h)p=h[l],l=="dangerouslySetInnerHTML"?m=p:
l=="children"||l in g||l=="value"&&"defaultValue"in g||l=="checked"&&"defaultChecked"in g||cn(e,l,null,p,o);for(l in g)p=g[l],l=="children"?f=p:l=="dangerouslyS\
etInnerHTML"?u=p:l=="value"?v=p:l=="checked"?b=p:c&&typeof p!="function"||h[l]===p||cn(e,l,p,h[l],o);if(u)c||m&&(u.__html==m.__html||u.__html==e.innerHTML)||(e.
innerHTML=u.__html),n.__k=[];else if(m&&(e.innerHTML=""),Kt(n.type=="template"?e.content:e,gn(f)?f:[f],n,t,r,k=="foreignObject"?"http://www.w3.org/1999/xhtml":o,
s,i,s?s[0]:t.__k&&Ee(t,0),c,d),s!=null)for(l=s.length;l--;)Yn(s[l]);c&&k!="textarea"||(l="value",k=="progress"&&v==null?e.removeAttribute("value"):v!=null&&(v!==
e[l]||k=="progress"&&!v||k=="option"&&v!=h[l])&&cn(e,l,v,h[l],o),l="checked",b!=null&&b!=e[l]&&cn(e,l,b,h[l],o))}return e}function Jn(e,n,t){try{if(typeof e=="f\
unction"){var r=typeof e.__u=="function";r&&e.__u(),r&&n==null||(e.__u=e(n))}else e.current=n}catch(o){$.__e(o,t)}}function ar(e,n,t){var r,o;if($.unmount&&$.unmount(
e),(r=e.ref)&&(r.current&&r.current!=e.__e||Jn(r,null,n)),(r=e.__c)!=null){if(r.componentWillUnmount)try{r.componentWillUnmount()}catch(s){$.__e(s,n)}r.base=r.__P=
r.__n=null}if(r=e.__k)for(o=0;o<r.length;o++)r[o]&&ar(r[o],n,t||typeof e.type!="function");t||Yn(e.__e),e.__c=e.__=e.__e=void 0}function Os(e,n,t){return this.constructor(
e,t)}function yn(e,n,t){var r,o,s,i;n==document&&(n=document.documentElement),$.__&&$.__(e,n),o=(r=typeof t=="function")?null:t&&t.__k||n.__k,s=[],i=[],Qn(n,e=(!r&&
t||n).__k=a(ee,null,[e]),o||fn,fn,n.namespaceURI,!r&&t?[t]:o?null:n.firstChild?vn.call(n.childNodes):null,s,!r&&t?t:o?o.__e:n.firstChild,r,i),tr(s,e,i),e.props.
children=null}vn=mn.slice,$={__e:function(e,n,t,r){for(var o,s,i;n=n.__;)if((o=n.__c)&&!o.__)try{if((s=o.constructor)&&s.getDerivedStateFromError!=null&&(o.setState(s.getDerivedStateFromError(
e)),i=o.__d),o.componentDidCatch!=null&&(o.componentDidCatch(e,r||{}),i=o.__d),i)return o.__E=o}catch(c){e=c}throw e}},Zt=0,ws=function(e){return e!=null&&e.constructor===
void 0},dn.prototype.setState=function(e,n){var t;t=this.__s!=null&&this.__s!=this.state?this.__s:this.__s=he({},this.state),typeof e=="function"&&(e=e(he({},t),
this.props)),e&&he(t,e),e!=null&&this.__v&&(n&&this._sb.push(n),Gt(this))},dn.prototype.forceUpdate=function(e){this.__v&&(this.__e=!0,e&&this.__h.push(e),Gt(this))},
dn.prototype.render=ee,ke=[],Yt=typeof Promise=="function"?Promise.prototype.then.bind(Promise.resolve()):setTimeout,Qt=function(e,n){return e.__v.__b-n.__v.__b},
hn.__r=0,Gn=Math.random().toString(8),un="__d"+Gn,Fe="__a"+Gn,Jt=/(PointerCapture)$|Capture$/i,Zn=0,Wn=Vt(!1),Vn=Vt(!0),ks=0;var qe,Y,Xn,sr,He=0,fr=[],J=$,or=J.__b,ir=J.__r,lr=J.diffed,cr=J.__c,ur=J.unmount,pr=J.__;function et(e,n){J.__h&&J.__h(Y,e,He||n),He=0;var t=Y.__H||(Y.__H={__:[],
__h:[]});return e>=t.__.length&&t.__.push({}),t.__[e]}function B(e){return He=1,As(vr,e)}function As(e,n,t){var r=et(qe++,2);if(r.t=e,!r.__c&&(r.__=[t?t(n):vr(void 0,
n),function(c){var d=r.__N?r.__N[0]:r.__[0],l=r.t(d,c);d!==l&&(r.__N=[l,r.__[1]],r.__c.setState({}))}],r.__c=Y,!Y.__f)){var o=function(c,d,l){if(!r.__c.__H)return!0;
var u=!1,m=r.__c.props!==c;if(r.__c.__H.__.some(function(p){if(p.__N){u=!0;var v=p.__[0];p.__=p.__N,p.__N=void 0,v!==p.__[0]&&(m=!0)}}),s){var f=s.call(this,c,d,
l);return u?f||m:f}return!u||m};Y.__f=!0;var s=Y.shouldComponentUpdate,i=Y.componentWillUpdate;Y.componentWillUpdate=function(c,d,l){if(this.__e){var u=s;s=void 0,
o(c,d,l),s=u}i&&i.call(this,c,d,l)},Y.shouldComponentUpdate=o}return r.__N||r.__}function ie(e,n){var t=et(qe++,3);!J.__s&&hr(t.__H,n)&&(t.__=e,t.u=n,Y.__H.__h.
push(t))}function me(e){return He=5,X(function(){return{current:e}},[])}function X(e,n){var t=et(qe++,7);return hr(t.__H,n)&&(t.__=e(),t.__H=n,t.__h=e),t.__}function mr(e,n){return He=8,X(function(){return e},n)}function Ps(){for(var e;e=fr.shift();){var n=e.__H;if(e.__P&&n)try{n.__h.some(_n),n.__h.some(Kn),n.__h=[]}catch(t){n.__h=[],J.__e(t,e.__v)}}}J.__b=function(e){Y=
null,or&&or(e)},J.__=function(e,n){e&&n.__k&&n.__k.__m&&(e.__m=n.__k.__m),pr&&pr(e,n)},J.__r=function(e){ir&&ir(e),qe=0;var n=(Y=e.__c).__H;n&&(Xn===Y?(n.__h=[],
Y.__h=[],n.__.some(function(t){t.__N&&(t.__=t.__N),t.u=t.__N=void 0})):(n.__h.some(_n),n.__h.some(Kn),n.__h=[],qe=0)),Xn=Y},J.diffed=function(e){lr&&lr(e);var n=e.
__c;n&&n.__H&&(n.__H.__h.length&&(fr.push(n)!==1&&sr===J.requestAnimationFrame||((sr=J.requestAnimationFrame)||Ts)(Ps)),n.__H.__.some(function(t){t.u&&(t.__H=t.
u,t.u=void 0)})),Xn=Y=null},J.__c=function(e,n){n.some(function(t){try{t.__h.some(_n),t.__h=t.__h.filter(function(r){return!r.__||Kn(r)})}catch(r){n.some(function(o){
o.__h&&(o.__h=[])}),n=[],J.__e(r,t.__v)}}),cr&&cr(e,n)},J.unmount=function(e){ur&&ur(e);var n,t=e.__c;t&&t.__H&&(t.__H.__.some(function(r){try{_n(r)}catch(o){n=
o}}),t.__H=void 0,n&&J.__e(n,t.__v))};var dr=typeof requestAnimationFrame=="function";function Ts(e){var n,t=function(){clearTimeout(r),dr&&cancelAnimationFrame(
n),setTimeout(e)},r=setTimeout(t,35);dr&&(n=requestAnimationFrame(t))}function _n(e){var n=Y,t=e.__c;typeof t=="function"&&(e.__c=void 0,t()),Y=n}function Kn(e){
var n=Y;e.__c=e.__(),Y=n}function hr(e,n){return!e||e.length!==n.length||n.some(function(t,r){return t!==e[r]})}function vr(e,n){return typeof n=="function"?n(e):
n}var lt={};bs(lt,{buildInputPack:()=>Qr,buildProgramJson:()=>Wr,buildStartRunPayload:()=>Fs,generateCommon:()=>Lr,generateCurriculum:()=>Ir,generateLearn:()=>Dr,
generatePdd:()=>at,generateSummary:()=>Gr,pgArr:()=>S,pgAsDoc:()=>Ve,pgBraceWords:()=>Yr,pgByOrder:()=>U,pgCell:()=>wr,pgCriteriaTable:()=>Ar,pgDocLib:()=>st,pgDocValue:()=>jr,
pgEffectiveBlocks:()=>ve,pgFamilyOf:()=>Ns,pgFill:()=>ge,pgFinish:()=>De,pgFirstSentence:()=>Rs,pgFirstVariant:()=>Hr,pgFocus:()=>Fr,pgFormatValue:()=>Ge,pgFrameStruck:()=>kr,
pgIndex:()=>Ie,pgInline:()=>$s,pgIsBuilderMade:()=>je,pgIsCatalogue:()=>wn,pgIsImportedOriginal:()=>Ye,pgIsQuoteStart:()=>tt,pgIsRunIn:()=>bn,pgIsTitleLine:()=>xe,
pgItem:()=>Ue,pgJson:()=>D,pgKeyed:()=>ue,pgLeadLabel:()=>$e,pgLibrary:()=>it,pgLowerFirst:()=>Br,pgMarkdownBlocks:()=>Us,pgModuleRefs:()=>Cr,pgPlainWords:()=>Ds,
pgProgram:()=>Oe,pgProgramLessons:()=>$r,pgProgramScripts:()=>rt,pgProgramView:()=>We,pgQuoteCount:()=>xr,pgReadable:()=>Sr,pgRenderSegment:()=>Tr,pgResolve:()=>Se,
pgRolesRow:()=>Ur,pgRuleApplies:()=>qr,pgSegments:()=>Pr,pgSettingsTable:()=>Or,pgSharedRange:()=>Er,pgSourceFiles:()=>Vr,pgTable:()=>Me,pgText:()=>pe,pgTidyValueText:()=>Rr,
pgTokens:()=>Mr,pgUndecided:()=>ot,pgUnlineage:()=>Nr,pgUsedModules:()=>zr,pgValueText:()=>Ze,pgVariantAdds:()=>Zr,planProgramCopy:()=>Hs});var _r="No {{short}}\
 value in the library. ACE: flag it; do not fill it in.",br="To decide";function S(e){return Array.isArray(e)?e:[]}function U(e,n){return(Number(e.order)||0)-(Number(
n.order)||0)}function D(e,n){if(e==null||e==="")return n;if(typeof e=="string")try{return JSON.parse(e)}catch{return n}return e}function wr(e){return String(e??
"").replace(/\\/g,"\\\\").replace(/\|/g,"\\|").replace(/\n+/g," ")}function Me(e){if(!e.length)return"";for(var n=e.reduce(function(i,c){return Math.max(i,c.length)},
0),t=function(i){for(var c=i.slice();c.length<n;)c.push("");return c},r=function(i){return"| "+t(i).map(wr).join(" | ")+" |"},o=[r(e[0]),"|"+t(e[0]).map(function(){
return" --- "}).join("|")+"|"],s=1;s<e.length;s++)o.push(r(e[s]));return o.join(`
`)}function ge(e,n){return String(e??"").replace(/\{\{([a-z_]+)\}\}/g,function(t,r){return Object.prototype.hasOwnProperty.call(n,r)?String(n[r]):t})}function kr(e){
return String(e).replace(/(\[Removed: )?~~([^~\n]+?)~~(\])?/g,function(n,t,r,o){return t&&o?n:"[Removed: ~~"+r+"~~]"})}var gr=["What it does.","Who and when.","\
Records.","Gates.","Payment and verification.","Settings.","Shared sections included.","Form content.","Off-platform.","Learn.","Indicators.","Open questions.",
"Curriculum.","Setup (off-platform, before launch).","Settings it reads.","Practice question.","Read aloud:","Steps:","Goal:","Key messages:","Option:","ID:","P\
rogram:","Status:","Read first:","Delivery:","Feedback:","Assessment bank.","Review note:"],zs=/^(Key messages|Discussion questions|Notes for the coach|Steps( \([^)]*\))?)$/,
Ls=["Key","Used in","Programs","Read by","Status","Asked by","Shown when"];function Ue(e,n){return e+String(n).replace(/\n/g,`
   `)}function $e(e){for(var n=0;n<gr.length;n++){var t=gr[n];if(e===t||e.indexOf(t+" ")===0)return t}return""}function xe(e){var n=String(e).replace(/^([A-Z][a-z]+( [a-z]+){0,3}) \((?!right\))[^()]*\)$/,
"$1");return n.length<=70&&/^[A-Z]/.test(n)&&!/[.:;,!?"”)\]*]$/.test(n)&&!/[@·|\n]/.test(n)&&n.split(/\s+/).length<=9}function bn(e){return!!$e(e)||/^[A-Z][a-z]+( [a-zA-Z-]+){0,3}( \([^)]{0,60}\))?\. /.
test(e)}function tt(e){return/^["“]/.test(e)}function xr(e){return(String(e).match(/["“”]/g)||[]).length}function Sr(e){var n=String(e).replace(/\n+$/,"").
split(`

`),t=function(P){return/^#{1,6} /.test(P)?"heading":/^\|/.test(P)?"table":/^(- |\d+\. |> )/.test(P)?"list":"para"},r={},o={};n.forEach(function(P){var x=P.match(
/^(#{1,6}) /);x&&(o[x[1].length]=!0)}),n.forEach(function(P,x){var L=(n[x+1]||"").match(/^(#{3,6}) /);L&&t(P)==="para"&&xe(P)&&!o[L[1].length-1]&&(r[x]=L[1].length-
1)});var s=0;n.forEach(function(P,x){var L=P.match(/^(#{2,6}) /),O=r[x]||(L?L[1].length:0);O&&(!s||O<s)&&(s=O)});for(var i=[],c=1,d=function(P){var x=$e(P);if(!x)
return P;var L=P.slice(x.length);return x==="ID:"&&(L=L.replace(/^ (\S+)/," `$1`")),"**"+x+"**"+L},l=0;l<n.length;){var u=n[l],m=t(u),f=n[l+1];if(m==="heading"){
c=u.match(/^#+/)[0].length,i.push(u),l++;continue}if(m!=="para"){i.push(u),l++;continue}if(r[l]){i.push(new Array(r[l]+1).join("#")+" "+u),l++;continue}if(f!=null&&
t(f)!=="heading"&&!$e(u)&&xe(u)&&!(t(f)==="para"&&xe(f))&&!(l&&t(n[l-1])==="para"&&xe(n[l-1]))){if(i.push(new Array(Math.min(c===1?s||2:c+1,6)+1).join("#")+" "+
u),l++,zs.test(u)){for(var p=[];l<n.length&&t(n[l])==="para"&&!xe(n[l]);)p.push(n[l++]);p.length&&i.push(p.map(function(P,x){return Ue(/^Steps/.test(u)?x+1+". ":
"- ",P)}).join(`
`))}continue}if(/^Screen \d+\. /.test(u)){i.push(u.replace(/^(Screen \d+\. [^.!?]{1,60}[.!?])( |$)/,"**$1**$2")),l++;continue}if(/^Key: /.test(u)){var v=u.split(
new RegExp("\\. (?=(?:"+Ls.join("|")+"): )"));if(v.length>1){i.push(v.map(function(P,x){var L=x<v.length-1?P+".":P;return"- "+L.replace(/^([^:]+):/,"**$1:**")}).
join(`
`)),l++;continue}}var b=u.match(/^([^\n]*?:) - (.+)$/);if(b){var p=b[2].split(/ - (?=[A-Z])/);if(p.length>1){i.push(b[1]),i.push(p.map(function(x){return Ue("- ",
x)}).join(`
`)),l++;continue}}var h=$e(u);if(i.push(d(u)),l++,h==="Practice question."||h==="Assessment bank."){for(;l<n.length&&t(n[l])==="para"&&!bn(n[l])&&!/^Feedback: /.
test(n[l]);){if(/\?$/.test(n[l])&&h==="Assessment bank."){i.push(n[l++]);continue}for(var g=[];l<n.length&&t(n[l])==="para"&&!bn(n[l])&&!/^Feedback: /.test(n[l])&&
!/\?$/.test(n[l]);)g.push(n[l++]);if(!g.length)break;i.push(g.map(function(P){return Ue("- ",P)}).join(`
`))}continue}var k=/:$/.test(u)||h==="Form content."||h==="Open questions.";if(!(!k||l>=n.length||t(n[l])!=="para")){if(tt(n[l])){for(var _=[],z=!1;l<n.length&&
t(n[l])==="para"&&(z||tt(n[l]));)xr(n[l])%2&&(z=!z),_.push("> "+n[l]),l++;i.push(_.join(`
>
`));continue}for(var E=/\bIn (this|the) order\b|^Steps:$/i.test(u),M=!h&&/:$/.test(u),w=[];l<n.length&&t(n[l])==="para";){var C=n[l];if(h==="Open questions."){if(xe(
C)&&w.length)break}else if(M){if(!/^[A-Z][^:.\n]{0,50}: /.test(C))break}else if(bn(C)||xe(C)&&n[l+1]!=null)break;w.push(C),l++}if(M&&w.length<2){l-=w.length;continue}
w.length&&i.push(w.map(function(P,x){return Ue(E?x+1+". ":"- ",M?P.replace(/^([^:]+):/,"**$1:**"):P)}).join(`
`))}}return i.join(`

`)+`
`}function Ds(e){return String(e).split(`
`).map(function(n){return n.replace(/^#{1,6} /,"").replace(/^>\s?/,"").replace(/^\s*(?:- |\d+\. )/,"")}).join(" ").replace(/\*\*/g,"").replace(/`/g,"").replace(
/(^|\s)- /g," ").replace(/[;.](?=\s|$)/g,"").replace(/\s+/g," ").trim()}function De(e,n,t){var r=kr(e);return je(n)?Sr(Cr(r,t)):r}function Cr(e,n){var t=String(
e);return S(n).forEach(function(r){t=t.replace(new RegExp("\\("+r[0]+"(?= module\\)|[,):])","g"),"("+r[1]).replace(new RegExp("\\| "+r[0]+"(?=: )","g"),"| "+r[1])}),
t}function Er(e,n){var t=S(n).map(function(s){return Number(String(s.code||"").replace(/^H/,""))}).filter(function(s){return s>0});if(!t.length)return e;var r=Math.
min.apply(null,t),o=Math.max.apply(null,t);return String(e).replace(/shared sections H(\d+) to H(\d+)/g,function(s,i,c){return Number(i)===r&&Number(c)===o?s:"s\
hared sections H"+r+" to H"+o})}function Mr(e){return{program:e.name||"",display_name:e.display_name||e.name||"",short:e.short_name||e.name||"",version:e.version||
"",generated:e.generated||"",replaces:e.replaces||"",prior_version:e.prior_version||"",prior_apps:e.prior_apps||"",coach:e.coach_display_name||"Coach",group:e.group_display_name||
"",curriculum_title:e.curriculum_title||""}}function Ie(e){var n={lib:e};return n.programs={},S(e.programs).forEach(function(t){n.programs[t.key]=t}),n.modules=
S(e.modules).slice().sort(U),n.options={},S(e.options).forEach(function(t){n.options[t.option_id]=t}),n.optionsByModule={},S(e.options).slice().sort(U).forEach(
function(t){(n.optionsByModule[t.module]=n.optionsByModule[t.module]||[]).push(t)}),n.settingDefs={},S(e.setting_defs).forEach(function(t){var r=t.option+"#"+(t.
form||0);(n.settingDefs[r]=n.settingDefs[r]||[]).push(t)}),Object.keys(n.settingDefs).forEach(function(t){n.settingDefs[t].sort(U)}),n.libTexts={},S(e.library_texts).
forEach(function(t){n.libTexts[t.key]=t.text}),n.lessons={},S(e.lessons).forEach(function(t){n.lessons[t.lesson_id+(t.program?"@"+t.program:"")]=t}),n.scripts=S(
e.scripts),n}function We(e,n){var t=e.lib,r=e.programs[n];if(!r)throw new Error('No program "'+n+'" in the library.');var o=function(i){return S(i).filter(function(c){
return c.program===n})},s={program:r,tokens:Mr(r)};return s.choices={},o(t.program_choices).forEach(function(i){s.choices[i.module]=i}),s.settings={},o(t.program_settings).
forEach(function(i){s.settings[i.setting]=i.value}),s.texts={},o(t.program_texts).forEach(function(i){s.texts[i.key]=i.text}),s.criteria=o(t.criteria).sort(function(i,c){
return i.number-c.number}),s.uses=o(t.script_uses).sort(U),s.lessons=o(t.program_lessons).sort(U),s.sessions=o(t.sessions).sort(U),s.specifics=o(t.specifics).sort(
U),s}function pe(e,n,t){return Object.prototype.hasOwnProperty.call(n.texts,t)?ge(n.texts[t],n.tokens):ge(e.libTexts[t]||"",n.tokens)}function Or(e,n,t,r){var o=e.
settingDefs[t+"#"+r]||[],s=[["Setting","Allowed values",n.tokens.short+" value"]];return o.forEach(function(i){var c=Object.prototype.hasOwnProperty.call(n.settings,
i.key)?n.settings[i.key]:je(n.program)?br:ge(_r,n.tokens);s.push([i.name,i.allowed_values,c])}),Me(s)}function Ar(e){var n=[["#","Criterion","Question read to h\
er","Evidence used instead, where it exists"]];return e.criteria.forEach(function(t){n.push([String(t.number),t.criterion,t.question,t.evidence])}),Me(n)}function Pr(e,n){
var t=n.texts["option:"+e.option_id+":__segments"],r=D(t,null)||D(e.segments,[]);return r.map(function(o){var s="option:"+e.option_id+":"+o.key;return Object.prototype.
hasOwnProperty.call(n.texts,s)?{key:o.key,label:o.label,text:n.texts[s]}:o})}function Tr(e,n,t,r){return ge(r,n.tokens).replace(/\{\{settings:(\d+)\}\}/g,function(o,s){
return Or(e,n,t.option_id,Number(s))})}function zr(e,n){return e.modules.map(function(t){var r=n.choices[t.code],o=r&&r.option?e.options[r.option]:null;return{module:t,
choice:r||null,option:o}})}function rt(e,n){for(var t=D(n.texts["scripts.order"],[]),r=[],o=n.program;o&&r.indexOf(o.key)<0;o=e.programs[o.copied_from||""])r.push(
o.key);return S(n.program.__wording).forEach(function(s){r.indexOf(s)<0&&r.push(s)}),t.map(function(s){for(var i=function(l){return e.scripts.filter(function(u){
return u.key===s&&(u.program||"")===l})[0]},c=i(n.program.key)||i(""),d=1;!c&&d<r.length;d++)c=i(r[d]);return c||null}).filter(Boolean)}function at(e,n){e=Ve(e,
n);var t=Ie(e),r=We(t,n),o=r.tokens,s=[],i=function(p){p!=null&&String(p).trim()!==""&&s.push(String(p).trim())};s.push("# "+pe(t,r,"pdd.title"));for(var c=1;c<=
5;c++)i(Er(pe(t,r,"pdd.header."+c),e.shared_sections));s.push("## 1. Instructions to ACE");var d=pe(t,r,"pdd.instructions");je(r.program)&&(d=d.split('"'+ge(_r,
o)+'"').join('"'+br+'"')),i(d),s.push("## 2. Scripts Dimagi writes (S12): status"),i(pe(t,r,"pdd.scripts.intro"));var l=[["Script or text","Used in","Status"]];
r.uses.forEach(function(p){l.push([p.label,p.used_in,p.status])}),s.push(Me(l)),s.push("### 2.1 Script text"),i(pe(t,r,"pdd.scripts.text_intro")),rt(t,r).forEach(
function(p,v){s.push("#### 2.1."+(v+1)+" "+p.heading);var b=p.program&&S(r.program.__wording).indexOf(p.program)>=0?Nr(p.text):p.text;i(ge(b,o).replace(/\{\{criteria\}\}/g,
Ar(r)))}),s.push("## 3. Modules");var u=zr(t,r),m=[];u.forEach(function(p){S(t.optionsByModule[p.module.code]).forEach(function(v){(!p.option||p.option.option_id!==
v.option_id)&&m.push(v.not_used_label||v.name)})}),i(pe(t,r,"pdd.modules.intro")+(m.length?" Options not used: "+m.join(", ")+".":"")),l=[["Module","Option ID"]],
u.forEach(function(p){l.push([p.module.name,p.option?p.choice.table_label||p.option.option_id:"Not used"])}),s.push(Me(l));var f=0;return u.forEach(function(p){
if(p.option){f+=1;var v=p.option;s.push("### 3."+f+" "+p.module.name);var b=p.choice.intro!=null&&p.choice.intro!==""?p.choice.intro:p.module.intro;i(ge(b,o)),s.
push("Option: "+v.name),s.push("ID: "+v.option_id+(v.id_note?" "+v.id_note:"")),Pr(v,r).forEach(function(h){i(Tr(t,r,v,h.text))})}}),s.push("## 4. Learn"),i(pe(
t,r,"pdd.learn.intro")),[["coach",pe(t,r,"pdd.learn.coach_heading")],["enum","Enumerator lessons, in order"]].forEach(function(p,v){s.push("### 4."+(v+1)+" "+p[1]);
var b=[["#","Lesson","Included because the program uses",o.prior_version?"Source in the "+o.prior_version+" build":"Lesson ID"]];r.lessons.filter(function(h){return h.
role===p[0]}).forEach(function(h,g){b.push([String(g+1),h.title,h.included_because,o.prior_version?h.source:h.lesson])}),s.push(Me(b))}),o.prior_version&&(s.push(
"### 4.3 What changes from the "+o.prior_version+" build"),i(pe(t,r,"pdd.learn.changes"))),s.push("## 5. "+o.short+" specifics and placeholders"),l=[["Item","Va\
lue"]],r.specifics.forEach(function(p){var v=ge(p.value,o);l.push([p.item,String(p.value).indexOf("{{")>=0&&!v.trim()?"Not set":v])}),s.push(Me(l)),De(s.join(`

`)+`
`,r.program,e.module_renames)}function Lr(e,n){e=Ve(e,n);var t=Ie(e),r=n&&t.programs[n]?We(t,n):{texts:{},tokens:{}},o=function(c){return pe(t,r,c)},s=[],i=function(c){
c!=null&&String(c).trim()!==""&&s.push(String(c).trim())};return s.push("# "+(o("common.title")||"PovGrad common build document")),i(o("common.front")),s.push("\
## 1. Platform facts"),i(o("common.platform_facts")),s.push("## 2. Standards"),i(o("common.standards_intro")),S(e.standards).slice().sort(U).forEach(function(c){
s.push("### "+c.code+". "+c.title),i(c.text)}),s.push("## 3. Shared sections"),i(o("common.shared_intro")),S(e.shared_sections).slice().sort(U).forEach(function(c){
s.push("### "+c.code+". "+c.title),i(c.text)}),De(s.join(`

`)+`
`,r.program,e.module_renames)}function Dr(e,n){e=Ve(e,n);var t=Ie(e),r=[],o=function(s){s!=null&&String(s).trim()!==""&&r.push(String(s).trim())};return r.push(
"# "+(t.libTexts["learn.title"]||"PovGrad Learn lesson text")),o(t.libTexts["learn.front"]),S(e.lessons).slice().sort(U).forEach(function(s){o(s.preface),r.push(
"### "+s.title),o(s.lesson_id+" · "+(s.role_label||(s.role==="enum"?"Enumerator":"Coach"))+" · "+s.tags),o(s.text)}),o(t.libTexts["learn.back"]),De(r.join(`

`)+`
`,n?t.programs[n]:null,e.module_renames)}function Ir(e,n){e=Ve(e,n);var t=Ie(e),r=We(t,n),o=["# "+(r.program.curriculum_title||r.program.name+" curriculum")];return r.
sessions.forEach(function(s){s.kind!=="front"&&o.push("### "+s.title),s.text&&s.text.trim()&&o.push(s.text.trim())}),De(o.join(`

`)+`
`,r.program,e.module_renames)}function wn(e){return!!(e&&Array.isArray(e.components))}function Ve(e,n){return wn(e)?st(Se(e,n),n):e}function ue(e){var n={};return S(
e).forEach(function(t){n[t.key]=t}),n}function ve(e,n,t){var r=t?S(e.programs).filter(function(d){return d.key===t})[0]:null,o=r?D(r.block_revisions,{}):{},s=ue(
e.blocks),i=S(e.blocks).filter(function(d){return d.type===n&&!d.revision_of}),c=i.map(function(d){return o[d.key]&&s[o[d.key]]?s[o[d.key]]:d});return Object.keys(
o).forEach(function(d){var l=s[o[d]];l&&l.type===n&&!s[d]&&c.push(l)}),c.slice().sort(U)}function Ge(e,n){if(n==null||n==="")return"";var t=e||{},r=S(D(t.options,
[])),o=function(s){var i=r.filter(function(c){return c.value===s})[0];return i?i.label:String(s)};return t.kind==="yes_no"?o(n===!0||n==="true"||n==="on"||n==="\
yes"):t.kind==="single_select"?o(n):t.kind==="multi_select"?S(n).map(o).join("; "):t.kind==="number"&&n&&typeof n=="object"?n.min!=null&&n.max!=null?n.min+" to "+
n.max:n.max!=null?"up to "+n.max:"at least "+n.min:t.kind==="money"&&n&&typeof n=="object"?(n.currency==="NGN"?"₦":n.currency?n.currency+" ":"")+Number(n.amount).
toLocaleString("en-US"):String(n)+(t.kind==="number"&&t.unit?" "+t.unit:"")}function Ze(e,n,t){if(!n)return"";var r=n.text!=null&&n.text!==""?String(n.text):Ge(
e,n.value);return!t||Ye(t)?r:(e&&r===Ge(e,n.value)&&(r=jr(e,n.value)),Rr(r))}function jr(e,n){var t=e||{};return["single_select","multi_select","yes_no"].indexOf(
t.kind)<0?Ge(e,n):Ge(e,n).split("; ").map(Br).join("; ")}function Br(e){return e=String(e),/^[A-Z][a-z]/.test(e)?e.charAt(0).toLowerCase()+e.slice(1):e}function je(e){
return!!e&&!Ye(e)&&!e.replaces}function Ye(e){return!!e&&!e.based_on&&!e.copied_from&&(e.status==="published"||e.published===!0)}function Rr(e){var n=String(e||
"").trim().replace(/\s*[;,]+$/,""),t=n.match(/^placeholder\s+until\s+(.+?)\s+(?:is|are)\s+known\.?$/i);return t?"To set before launch: "+t[1]:n}var yr=/placeholder|to be set|set before launch/i,
Is="community-entry.walk#0/focus";function Nr(e){return String(e??"").replace(/\*\*(Changed|Added|Removed) since v0\.\d+ \[/g,"**$1 in Sophie's 10 Dec changes, \
not yet confirmed by her [")}function Fr(e,n){var t=S(e.program_components).filter(function(o){return o.program===n&&o.component==="community-entry"})[0],r=t?D(
t.values,{})[Is]:null;return r&&r.value?String(r.value):"farming"}function qr(e,n,t){if(e.focus&&e.focus!==n)return!1;var r=S(D(e.when,[]));return r.length?e.match===
"all"?r.every(function(o){return t[o]}):r.some(function(o){return t[o]}):!0}function Hr(e,n){var t=S(e.variants).filter(function(r){return r.component===n}).sort(
U)[0];return t?t.key:""}var js="Before building, compare this document with the {{replaces}} build ({{prior_apps}}). List, before any build work: (a) anything t\
his document leaves unspecified; (b) anything that conflicts within this document, with the common build document, or with the {{prior_version}} build; (c) for \
each form, the shared sections you will include and the settings you will apply; (d) the Learn lessons for each role.",Bs="Before any build work, list: (a) anyt\
hing this document leaves unspecified; (b) anything that conflicts within this document or with the common build document; (c) for each form, the shared section\
s you will include and the settings you will apply; (d) the Learn lessons for each role.";function Se(e,n){if(!wn(e)||!n||e.__resolvedFor===n)return e;var t=S(e.
programs).filter(function(y){return y.key===n})[0];if(!t)return e;var r={};Object.keys(e).forEach(function(y){r[y]=e[y]}),Object.defineProperty(r,"__resolvedFor",
{value:n,enumerable:!1});var o=function(y){return y.program===n},s=S(e.components),i={};S(e.program_components).filter(o).forEach(function(y){i[y.component]=!0});
var c=s.filter(function(y){return!i[y.key]}).map(function(y){return{program:n,component:y.key,enabled:!!y.required,variant:Hr(e,y.key),values:{},table_label:"",
intro:"",note:""}});c.length&&(r.program_components=S(e.program_components).concat(c));var d=S(e.library_rules);if(Ye(t)||!d.length)return r;var l=Fr(r,n),u=S(r.
program_components).filter(o),m={};u.forEach(function(y){y.enabled&&y.variant&&(m[y.variant]=!0)});var f=d.filter(function(y){return qr(y,l,m)}),p=function(y){return f.
filter(function(j){return j.kind===y}).sort(U)},v=function(y){return S(e[y]).some(o)},b=Object.assign({},t),h=d.filter(function(y){return y.kind==="curriculum"}),
g=p("curriculum")[0];if(!b.curriculum&&g&&(b.curriculum=g.target),b.curriculum&&!b.curriculum_title){var k=h.filter(function(y){return y.target===b.curriculum})[0];
k&&(b.curriculum_title=k.label)}var _=Object.assign({},D(t.block_revisions,{}));p("block").forEach(function(y){_[y.target]||(_[y.target]=y.text)}),b.block_revisions=
_;var z=p("family")[0],E=z?S(D(z.extra,{}).programs):[];Object.defineProperty(b,"__wording",{value:E,enumerable:!1}),r.programs=S(e.programs).map(function(y){return y.
key===n?b:y});var M=s.filter(function(y){return y.code}).sort(function(y,j){return y.library_order-j.library_order}).filter(function(y){return u.some(function(j){
return j.component===y.key&&j.enabled&&j.variant})}),w={};M.forEach(function(y,j){w[y.key]="3."+(j+1)});var C=function(y){return String(y??"").replace(/\{\{sec:([a-z-]+)\}\}/g,
function(j,H){return w[H]||"\0"}).replace(/\u0000[^;,]*([;,]\s*)?/g,"").replace(/[;,]\s*$/,"").trim()};if(r.program_components=S(r.program_components).map(function(y){
if(!o(y)||!y.enabled||!y.variant)return y;var j=y.intro||(p("intro").filter(function(V){return V.target===y.variant})[0]||{}).text||"",H=y.table_label||(p("tabl\
e_label").filter(function(V){return V.target===y.variant})[0]||{}).text||"";return j===(y.intro||"")&&H===(y.table_label||"")?y:Object.assign({},y,{intro:j,table_label:H})}),
!v("program_lessons")){var P=[];["coach","enum"].forEach(function(y){p("lesson").filter(function(j){return j.role===y}).forEach(function(j,H){P.push({program:n,
role:y,order:H+1,title:j.label,lesson:j.target,included_because:j.text,source:""})})}),r.program_lessons=S(e.program_lessons).concat(P)}var x=p("script_use");v(
"script_uses")||(r.script_uses=S(e.script_uses).concat(x.map(function(y,j){var H=D(y.extra,{});return{program:n,order:j+1,label:y.label,used_in:C(H.used_in),status:C(
y.text),script:y.target||""}}))),v("criteria")||(r.criteria=S(e.criteria).concat(p("criterion").map(function(y,j){var H=D(y.extra,{});return{program:n,number:j+
1,criterion:y.label,question:y.text,evidence:H.evidence||"",required:!!H.required,alone_only:!!H.alone_only}}))),v("specifics")||(r.specifics=S(e.specifics).concat(
p("specific").map(function(y,j){return{program:n,order:j+1,item:y.label,value:y.text}})));var L={};S(e.program_overrides).filter(o).forEach(function(y){L[y.key]=
!0});var O=[],A=function(y,j){!L[y]&&j!=null&&(O.push({program:n,key:y,text:j,source:"library rule"}),L[y]=!0)};p("wording").forEach(function(y){var j=y.text;y.
target==="pdd.instructions"&&(j=j.replace("{{compare}}",b.replaces?js:Bs)),y.target==="common.platform_facts"&&(j=Ur(j,b)),A(y.target,j)}),b.replaces||A("pdd.he\
ader.1","Program: {{display_name}}. Version: {{version}}"+(b.generated?", generated {{generated}}":"")+", from the PovGrad option spec library v2.");var I=S(r.script_uses).
filter(o).sort(U),F=I.filter(function(y){return!y.script&&/^(placeholder|outlines|curriculum doc|in the curriculum doc)/i.test(String(y.status))}).map(function(y){
var j=String(y.label).replace(/\s*\([^)]*\)\s*$/,"");return j.charAt(0).toLowerCase()+j.slice(1)});A("pdd.header.3","Status: ready for ACE's first pass, with pl\
aceholders. Every S12 script is drafted (section 2.1). "+(F.length?"Still outstanding: "+F.join("; ")+"; each is marked where it is used. ":"")+"Placeholder val\
ues are flagged in each module and in section 5."),A("pdd.header.5","Companion documents (generated from the library; do not edit them):"+(b.curriculum_title&&b.
curriculum!=="none"?" - Curriculum: {{curriculum_title}}.":"")+" - Learn lesson text: PovGrad Learn lesson text");var R=String(b.coach_display_name||"Coach"),N=S(
e.doc_texts).filter(function(y){return y.key==="pdd.learn.intro"})[0];if(N&&R.toLowerCase()!=="coach"&&A("pdd.learn.intro",String(N.text).replace(/The lesson text writes "coach"[^\n]*$/,
'The lesson text writes "coach"; in this program every lesson, screen and message shows '+R+" instead (common build document, Roles).")),!L["scripts.order"]){var Z=x.
filter(function(y){return y.target&&D(y.extra,{}).text_order}).sort(function(y,j){return D(y.extra,{}).text_order-D(j.extra,{}).text_order}).map(function(y){return y.
target}).filter(function(y,j,H){return H.indexOf(y)===j});A("scripts.order",JSON.stringify(Z))}return O.length&&(r.program_overrides=S(e.program_overrides).concat(
O)),v("program_lessons")||(r.blocks=S(e.blocks).concat($r(e,b,r))),r}function Ur(e,n){var t=String(e).split(`
`),r=t.findIndex(function(s){return/^\| Program \| Coach role shown in the apps as \|/.test(s)});if(r<0||t.some(function(s){return s.indexOf("| "+n.name+" |")===
0}))return e;for(var o=r+1;o<t.length&&/^\|/.test(t[o]);)o++;return t.splice(o,0,"| "+n.name+" | "+(n.coach_display_name||"Coach")+" |"),t.join(`
`)}function $r(e,n,t){var r=function(d){var l=S(t.specifics).filter(function(u){return u.program===n.key&&u.item===d})[0];return l?String(l.value):""},o=S(e.blocks).
filter(function(d){return d.type==="lesson"&&/\.program$/.test(String(D(d.meta,{}).lesson_id||""))}),s=n.coach_display_name||"Coach",i=["Consumption transfer","\
Grant"].map(function(d){var l=r(d);return l&&!/^Not set$/.test(l)?d+": "+l.replace(/\s*\*\*[^*]+\*\*[^]*$/,""):""}).filter(Boolean),c=r("Graduation").replace(/\s*\*\*[^*]+\*\*[^]*$/,
"");return["coach","enum"].map(function(d){var l=o.filter(function(m){return D(m.meta,{}).role===d}).sort(U)[0]||{order:0},u=["Screen 1. What "+n.name+" is. "+n.
name+" is a graduation program: it works with women in the poorest households until each can earn a steady living."];return i.length&&u.push("Screen 2. What eac\
h woman gets. "+i.join(" ")),c&&u.push("Screen 3. How she graduates. "+c),u.push("Screen "+(u.length+1)+". Your role. "+(d==="coach"?"You are the "+s.toLowerCase()+
". The lessons that follow teach your work in the order it happens.":"You are the enumerator: you run the surveys and the graduation assessment. The lessons tha\
t follow teach them.")),u.push("Review note: generated from this program's settings (its PDD section 5). Dimagi writes the final text before a build (S11)."),{key:"\
lesson."+d+".program@"+n.key,type:"lesson",title:"The program and your role",summary:"",body:u.join(`

`),used_by:[],program:n.key,revision_of:"",status:"generated",source:"Generated from the program's settings",order:(Number(l.order)||0)-.5,meta:{lesson_id:d+".p\
rogram",role:d,role_label:d==="coach"?s:"Enumerator",tags:n.name,preface:""}}})}function st(e,n){e=Se(e,n);var t=S(e.components).filter(function(p){return p.code}),
r=ue(t),o=ue(e.blocks),s=ue(e.choices),i=S(e.programs),c=ue(i),d=function(p){return o[p]?o[p].body:""},l={},u=je(c[n]);l.modules=t.map(function(p){return{code:p.
code,name:u?p.name:p.pdd_name||p.name,order:p.library_order,intro:p.intro||""}}),l.module_renames=u?t.filter(function(p){return p.pdd_name&&p.pdd_name!==p.name}).
map(function(p){return[p.pdd_name,p.name]}):[],l.options=S(e.variants).filter(function(p){return r[p.component]}).map(function(p){return{option_id:p.key,module:(r[p.
component]||{}).code,name:p.name,id_note:p.id_note||"",not_used_label:p.not_used_label||"",order:p.order,segments:S(D(p.sections,[])).map(function(v){return{key:v.
key,label:v.label,text:v.text!=null?v.text:d(v.block)}})}});var m=S(e.program_components),f={};return m.forEach(function(p){Object.keys(D(p.values,{})).forEach(
function(v){f[p.program+"|"+v]=!0})}),l.setting_defs=S(e.choices).filter(function(p){return!p.only_if_set||n&&f[n+"|"+p.key]}).map(function(p){return{key:p.key,
option:p.variant,form:p.table,name:p.label,allowed_values:p.allowed_values,order:p.order}}),l.library_texts=S(e.doc_texts),l.programs=i,l.program_choices=m.map(
function(p){return{program:p.program,module:(r[p.component]||{}).code,option:p.enabled&&p.variant||"",table_label:p.table_label||"",intro:p.intro||""}}),l.program_settings=
[],m.forEach(function(p){var v=D(p.values,{});Object.keys(v).forEach(function(b){l.program_settings.push({program:p.program,setting:b,value:Ze(s[b],v[b],c[p.program])})})}),
l.program_texts=S(e.program_overrides),l.scripts=S(e.blocks).filter(function(p){return p.type==="script"&&!p.revision_of}).map(function(p){var v=D(p.meta,{});return{
key:v.script_key,program:p.program||"",heading:p.title,text:p.body,programs:v.programs||""}}),l.lessons=ve(e,"lesson",n).map(function(p){var v=D(p.meta,{});return{
lesson_id:v.lesson_id,program:p.program||"",role:v.role,role_label:v.role_label,title:p.title,tags:v.tags,text:p.body,preface:v.preface||"",order:p.order}}),l.sessions=
[],i.forEach(function(p){S(e.blocks).filter(function(v){var b=D(v.meta,{});return(v.type==="coaching_session"||v.type==="curriculum_intro")&&b.curriculum===(p.curriculum||
p.key)}).forEach(function(v){var b=D(v.meta,{});l.sessions.push({program:p.key,order:v.order,kind:b.kind,number:b.number,title:v.type==="curriculum_intro"?"":v.
title,text:v.body})})}),l.standards=ve(e,"standard",n).map(function(p){var v=D(p.meta,{});return{code:v.code,title:v.title,text:p.body,order:p.order}}),l.shared_sections=
ve(e,"shared_section",n).map(function(p){var v=D(p.meta,{});return{code:v.code,title:v.title,text:p.body,order:p.order}}),["criteria","script_uses","program_les\
sons","specifics"].forEach(function(p){l[p]=S(e[p])}),l}function Rs(e){var n=String(e||"").replace(/^What it does\.\s*/,"").split(`
`)[0],t=n.match(/^(.+?[.!?])(\s|$)/);return t?t[1]:n}function Oe(e,n){var t=S(e.programs).filter(function(r){return r.key===n})[0];if(!t)throw new Error('No pro\
gram "'+n+'" in the library.');return t}function Ns(e){return String(e.based_on||e.key).split("-")[0]}function ot(e,n){e=Se(e,n);var t=Oe(e,n),r=[];S(e.open_questions).
slice().sort(U).forEach(function(i){var c=S(D(i.programs,[])),d=S(t.__wording);i.status!=="settled"&&(c.indexOf(n)>=0||c.indexOf(t.based_on)>=0||d.some(function(l){
return c.indexOf(l)>=0}))&&r.push({kind:"open-question",key:i.key,title:i.title,components:D(i.components,[]),blocks:D(i.blocks,[])})});var o=D(t.block_revisions,
{});S(e.blocks).forEach(function(i){var c=i.program===n||Object.keys(o).some(function(d){return o[d]===i.key});c&&/^reconstructed/.test(String(i.status||""))&&r.
push({kind:"reconstructed",key:i.key,title:i.title+": reconstructed, confirm with Sophie",detail:i.source||""})});var s=ue(e.choices);return S(e.program_components).
filter(function(i){return i.program===n&&i.enabled}).forEach(function(i){var c=D(i.values,{});Object.keys(c).forEach(function(d){var l=Ze(s[d],c[d],t);yr.test(l)&&
r.push({kind:"placeholder",key:d,title:((s[d]||{}).label||d)+": "+l})})}),S(e.specifics).filter(function(i){return i.program===n&&yr.test(String(i.value))}).forEach(
function(i){r.push({kind:"placeholder",key:"specifics:"+i.item,title:i.item})}),S(e.program_changes).filter(function(i){return i.program===n&&i.result==="skippe\
d"}).forEach(function(i){r.push({kind:"not-applied",key:i.delta_id,title:i.delta_id+" was not applied",detail:i.reason})}),r}var nt=["Consumption transfer","Gra\
nt","Graduation"];function Gr(e,n){if(e=Se(e,n),!wn(e))throw new Error("generateSummary needs the component catalogue.");var t=Oe(e,n),r=S(e.components).slice().
sort(function(w,C){return w.library_order-C.library_order}),o=ue(e.variants),s={};S(e.program_components).filter(function(w){return w.program===n}).forEach(function(w){
s[w.component]=w});var i=r.filter(function(w){return s[w.key]&&s[w.key].enabled&&s[w.key].variant}),c=String(t.coach_display_name||"coach").toLowerCase(),d=S(e.
phases).slice().sort(U),l=["# "+t.name+" "+(t.version||"")+" at a glance"];l.push(t.name+" is a graduation program. A "+c+" works with each woman; an independen\
t enumerator runs the surveys. It uses "+i.length+" of the "+r.length+" components in the PovGrad library, in "+d.length+" phases: "+d.map(function(w){return w.
name.charAt(0).toLowerCase()+w.name.slice(1)}).join("; ")+".");var u=S(e.specifics).filter(function(w){return w.program===n&&nt.indexOf(w.item)>=0&&!/^placeholder/i.
test(String(w.value))}).sort(function(w,C){return nt.indexOf(w.item)-nt.indexOf(C.item)});u.length&&(l.push("## What she receives and when"),l.push(u.map(function(w){
return"- **"+w.item+":** "+String(w.value).replace(/\s*\*\*(Changed|Added|Removed) since[^]*$/,"").trim()}).join(`
`))),d.forEach(function(w){var C=r.filter(function(L){return L.phase===w.key}).sort(U),P=C.filter(function(L){return i.indexOf(L)>=0}).map(function(L){var O=o[s[L.
key].variant]||{};return"- **"+L.name+"** ("+(O.name||s[L.key].variant)+"): "+L.purpose}),x=C.filter(function(L){return i.indexOf(L)<0}).map(function(L){return L.
name});l.push("## "+w.name),P.length&&l.push(P.join(`
`)),x.length&&l.push("Not used: "+x.join(", ")+".")});var m=S(e.criteria).filter(function(w){return w.program===n}).sort(function(w,C){return w.number-C.number});
if(m.length){var f=s.graduation||{},p=D(f.values,{}),v=Object.keys(p).filter(function(w){return/\/rule$/.test(w)})[0];l.push("## Graduation"),l.push("A woman gr\
aduates when she meets "+(v?Ze(null,p[v]):"the program's rule")+", measured by the enumerator:"),l.push(m.map(function(w){return"- "+String(w.criterion).replace(
/\s*\(required\)\s*/i,"").replace(/\s*\*\*(Changed|Added|Removed) since.*$/,"")+(w.required?" (required)":"")}).join(`
`))}var b=ot(e,n),h=ue(e.blocks);if(b.length){l.push("## Still to decide");var g=[["open-question","Open questions"],["reconstructed","Wording to confirm with S\
ophie Feintuch"],["placeholder","Placeholders to set before launch"],["not-applied","Changes not applied"]];g.forEach(function(w){var C=b.filter(function(x){return x.
kind===w[0]});if(C.length){var P=C.map(function(x){return x.kind==="open-question"?x.title.replace(/[.:\s]+$/,""):x.kind==="reconstructed"?(h[x.key]||{}).title||
x.key:x.kind==="not-applied"?x.key:x.title.replace(/:.*$/,"")});je(t)?l.push("**"+w[1]+"** ("+C.length+"):",P.map(function(x){return"- "+x}).join(`
`)):l.push("**"+w[1]+"** ("+C.length+"): "+P.join("; ")+".")}})}var k=S(e.program_changes).filter(function(w){return w.program===n});if(l.push("## Where this ve\
rsion comes from"),t.based_on){var _=S(e.programs).filter(function(w){return w.key===t.based_on})[0]||{},z=function(w){return k.filter(function(C){return C.result===
w}).length};l.push((_.name||t.based_on)+" "+(_.version||"")+" with Sophie Feintuch's changes since then: "+z("applied")+" applied, "+z("reconstructed")+" rebuil\
t from her emails (to confirm with her) and "+z("skipped")+" not applied. The design doc marks each change where it lands.")}else if(Ye(t))l.push("Imported from\
 the PovGrad option spec library v2"+(t.generated?" as generated on "+t.generated:"")+".");else if(t.copied_from){var E=S(e.programs).filter(function(w){return w.
key===t.copied_from})[0]||{};l.push("Started from "+((E.name||t.copied_from)+" "+(E.version||"")).trim()+".")}else{var M=S(e.programs).filter(function(w){return w.
key===S(t.__wording)[0]})[0];l.push("Started from scratch in the PovGrad library: the components, options and settings chosen here, with the library's rules for\
 everything else"+(M?" (where the latest programs word a thing differently, "+M.name+"'s wording, from its focus)":"")+". Wording from Sophie Feintuch's 10 Dec \
changes is not yet confirmed by her.")}return De(l.join(`

`)+`
`,t)}function Wr(e,n,t){t=t||{},e=Se(e,n);var r=Oe(e,n),o=st(e,n),s=S(e.choices),i=ue(s),c=ue(e.variants),d={},l=function(h){h&&(d[h]=!0)};ve(e,"standard",n).forEach(
function(h){l(h.key)}),ve(e,"shared_section",n).forEach(function(h){l(h.key)});var u=S(e.program_components).filter(function(h){return h.program===n}),m=S(e.components).
slice().sort(function(h,g){return h.library_order-g.library_order}).map(function(h){var g=u.filter(function(E){return E.component===h.key})[0]||{},k=g.enabled&&
g.variant?c[g.variant]:null,_=D(g.values,{});k&&(S(D(k.sections,[])).forEach(function(E){l(E.block)}),S(e.blocks).filter(function(E){return E.type==="instrument"&&
S(D(E.used_by,[])).indexOf(k.key)>=0}).forEach(function(E){l(E.key)}));var z=S(e.variants).filter(function(E){return E.component===h.key&&(!k||E.key!==k.key)}).
sort(U).map(function(E){return{key:E.key,name:E.not_used_label||E.name,forms:S(D(E.adds,{}).forms)}});return{key:h.key,name:h.name,phase:h.phase,enabled:!!k,pdd_module:!!h.
code,variant:k?{key:k.key,name:k.name,adds:Zr(k)}:null,options_not_used:z,choices:k?s.filter(function(E){return E.variant===k.key&&(!E.only_if_set||_[E.key])}).
sort(function(E,M){return E.table-M.table||U(E,M)}).map(function(E){var M=_[E.key];return{key:E.key,label:E.label,kind:E.kind,unit:E.unit||"",value:M?M.value===
void 0?null:M.value:null,text:M?Ze(E,M,r):"",set:!!M}}):[]}}),f=Ie(o),p=We(f,n);rt(f,p).forEach(function(h){l("script."+h.key+(h.program?"@"+h.program:""))}),S(
o.program_lessons).filter(function(h){return h.program===n&&h.lesson}).forEach(function(h){var g=ve(e,"lesson",n).filter(function(k){return D(k.meta,{}).lesson_id===
h.lesson&&(!k.program||k.program===(r.based_on||r.key))})[0];g&&l(g.key)}),S(e.blocks).filter(function(h){var g=D(h.meta,{});return(h.type==="coaching_session"||
h.type==="curriculum_intro")&&g.curriculum===(r.curriculum||r.key)}).forEach(function(h){l(h.key)});var v=S(o.program_lessons).filter(function(h){return h.program===
n}).sort(function(h,g){return h.role<g.role?-1:h.role>g.role?1:U(h,g)}),b=S(e.blocks).filter(function(h){var g=D(h.meta,{});return h.type==="coaching_session"&&
g.curriculum===(r.curriculum||r.key)}).sort(U);return{format:"povgrad-program/1",source:"povgrad-library",library_version:t.libraryVersion||"",program:{key:r.key,
name:r.name,version:r.version||"",status:r.status||"",based_on:r.based_on||"",generated:r.generated||"",replaces:r.replaces||"",coach_role:r.coach_display_name||
"Coach",savings_group_name:r.group_display_name||"",block_revisions:D(r.block_revisions,{})},components:m,blocks:Object.keys(d).sort(),criteria:S(e.criteria).filter(
function(h){return h.program===n}).sort(function(h,g){return h.number-g.number}).map(function(h){return{number:h.number,criterion:h.criterion,required:!!h.required,
alone_only:!!h.alone_only}}),changes:S(e.program_changes).filter(function(h){return h.program===n}).sort(U).map(function(h){return{id:h.delta_id,result:h.result,
change:h.change,target:h.target,location:h.location,source:h.source}}),undecided:ot(e,n),lessons:v.map(function(h){return{role:h.role,order:Number(h.order),title:h.
title,lesson:h.lesson||""}}),curriculum:{title:r.curriculum_title||"",sessions:b.map(function(h){var g=D(h.meta,{});return{kind:g.kind,number:g.number,title:h.title.
replace(/^(Session|Financial education) \d+\.\s*/,"")}})},standards:ve(e,"standard",n).map(function(h){var g=D(h.meta,{});return{code:g.code,title:g.title,locked:!!g.
locked,decided:!!g.decided}}),shared_sections:ve(e,"shared_section",n).map(function(h){var g=D(h.meta,{});return{code:g.code,title:g.title}}),brace_words:Yr(e,n),
source_files:Vr(e,Object.keys(d))}}function Vr(e,n){var t={};return S(n).forEach(function(r){t[r]=!0}),S(e.blocks).filter(function(r){return r.type==="instrumen\
t"&&t[r.key]}).sort(U).map(function(r){var o=D(r.meta,{}).source_file;return o&&o.drive_file_id?{block:r.key,title:r.title,drive_file_id:String(o.drive_file_id),
name:String(o.name||r.title),mime_type:String(o.mime_type||""),published_by:String(o.published_by||"")}:null}).filter(Boolean)}function Zr(e){var n=D(e.adds,{});
return{forms:S(n.forms),roles:S(n.roles),payments:S(n.payments),lessons:S(n.lessons)}}function Yr(e,n){e=Se(e,n);for(var t=Oe(e,n),r=at(e,n),o={},s=/(^|[^{])\{([a-z][a-z \-]{1,40})\}(?!\})/g,
i;i=s.exec(r);)i[2]!=="braces"&&(o[i[2]]=!0);var c=function(p){return String(p||"").toLowerCase()},d=S(e.program_components).filter(function(p){return p.program===
n&&p.enabled}),l=d.map(function(p){return p.variant}),u=S(e.choices).filter(function(p){return l.indexOf(p.variant)>=0}),m={};d.forEach(function(p){var v=D(p.values,
{});Object.keys(v).forEach(function(b){m[b]=(v[b]||{}).text||""})});var f=S(e.specifics).filter(function(p){return p.program===n});return Object.keys(o).sort().
map(function(p){if(p==="coach")return{word:p,source:"program.coach_display_name"};if(p==="savings group"&&t.group_display_name)return{word:p,source:"program.gro\
up_display_name"};var v=u.filter(function(h){return[h.allowed_values,h.typing_note,h.help,m[h.key]].some(function(g){return c(g).indexOf("{"+p+"}")>=0})||c(h.label).
indexOf(p)>=0})[0];if(v)return{word:p,source:"choice:"+v.key};var b=f.filter(function(h){return c(h.item).indexOf(p)>=0})[0];return b?{word:p,source:"specifics:"+
b.item}:{word:p,source:null}})}function Qr(e,n,t){t=t||{},e=Se(e,n);var r=Oe(e,n),o=Wr(e,n,t),s={program_summary:Gr(e,n),pdd:at(e,n),common:Lr(e,n),learn:Dr(e,n),
curriculum:Ir(e,n),program_json:o,undecided:o.undecided};return s.documents=[{kind:"pdd",title:(r.name+" PDD "+(r.version||"")).trim(),markdown:s.pdd},{kind:"co\
mmon",title:"PovGrad common build document",markdown:s.common},{kind:"summary",title:r.name+" "+(r.version||"")+" at a glance",markdown:s.program_summary},{kind:"\
learn",title:"PovGrad Learn lesson text",markdown:s.learn}],s.curriculum.split(`
`).filter(function(i){return i.trim()}).length>1&&s.documents.push({kind:"curriculum",title:r.curriculum_title||r.name+" curriculum",markdown:s.curriculum}),s.documents.
push({kind:"program-json",title:r.name+" "+(r.version||"")+" program.json",markdown:JSON.stringify(o,null,2)+`
`}),s}function Fs(e,n,t){t=t||{};var r=Oe(e,n),o=Qr(e,n,t);return{program_id:t.programId!=null?String(t.programId):r.key,program_name:r.name,program_version:r.version||
"",library_version:t.libraryVersion||"",documents:o.documents,source_files:o.program_json.source_files.map(function(s){return{block:s.block,title:s.title,drive_file_id:s.
drive_file_id,name:s.name}})}}var qs=["program_components","program_overrides","criteria","script_uses","program_lessons","specifics"];function Hs(e,n,t){var r={};
return qs.forEach(function(o){r[o]=S(e[o]).filter(function(s){return s.program===n}).map(function(s){var i={};return Object.keys(s).forEach(function(c){["id","c\
reated_at","updated_at","created_by"].indexOf(c)<0&&(i[c]=s[c])}),i.program=t.key,JSON.parse(JSON.stringify(i))})}),r}function it(e){var n=e||{},t=function(s,i){
return S(s).slice().sort(i||U)},r={phases:t(n.phases).map(function(s){return Object.assign({},s,{components:[]})}),components:t(n.components,function(s,i){return s.
library_order-i.library_order}).map(function(s){return Object.assign({},s,{variants:[]})}),variants:t(n.variants).map(function(s){return Object.assign({},s,{sections:D(
s.sections,[]),adds:D(s.adds,{}),choices:[]})}),choices:t(n.choices,function(s,i){return s.table-i.table||U(s,i)}).map(function(s){return Object.assign({},s,{options:D(
s.options,[])})}),blocks:t(n.blocks).map(function(s){return Object.assign({},s,{used_by:D(s.used_by,[]),meta:D(s.meta,{})})}),programs:S(n.programs).map(function(s){
return Object.assign({},s,{block_revisions:D(s.block_revisions,{}),components:{}})}),openQuestions:t(n.open_questions).map(function(s){return Object.assign({},s,
{components:D(s.components,[]),blocks:D(s.blocks,[]),programs:D(s.programs,[])})})},o={};return["phases","components","variants","choices","blocks","programs","\
openQuestions"].forEach(function(s){o[s]=ue(r[s])}),r.components.forEach(function(s){o.phases[s.phase]&&o.phases[s.phase].components.push(s.key)}),r.variants.forEach(
function(s){o.components[s.component]&&o.components[s.component].variants.push(s.key)}),r.choices.forEach(function(s){o.variants[s.variant]&&o.variants[s.variant].
choices.push(s.key)}),S(n.program_components).forEach(function(s){var i=o.programs[s.program];i&&(i.components[s.component]=Object.assign({},s,{values:D(s.values,
{})}))}),r.programs.forEach(function(s){r.components.forEach(function(i){s.components[i.key]||(s.components[i.key]={program:s.key,component:i.key,enabled:!!i.required,
variant:i.variants[0]||"",values:{},table_label:"",intro:"",note:""})})}),r.byKey=o,r}function Us(e){for(var n=String(e||"").split(`
`),t=[],r=0,o=function(u){for(var m=[],f="",p=u.trim().replace(/^\|/,"").replace(/\|$/,""),v=0;v<p.length;v++){if(p[v]==="\\"&&p[v+1]==="|"){f+="|",v++;continue}
if(p[v]==="|"){m.push(f.trim()),f="";continue}f+=p[v]}return m.push(f.trim()),m};r<n.length;){var s=n[r];if(!s.trim()){r++;continue}var i=s.match(/^(#{1,6}) (.*)$/);
if(i){t.push({type:"heading",level:i[1].length,text:i[2]}),r++;continue}if(/^\|/.test(s)){for(var c=[];r<n.length&&/^\|/.test(n[r]);)/^\|(\s*-{3,}\s*\|)+\s*$/.test(
n[r])||c.push(o(n[r])),r++;t.push({type:"table",rows:c});continue}if(/^(- |\d+\. )/.test(s)){for(var d=/^\d+\. /.test(s),l=[];r<n.length&&/^(- |\d+\. )/.test(n[r]);)
l.push(n[r].replace(/^(- |\d+\. )/,"")),r++;t.push({type:"list",ordered:d,items:l});continue}t.push({type:"para",text:s}),r++}return t}function $s(e){var n=String(
e||"").split(/(\*\*[^*]+\*\*)/);return n.filter(function(t){return t!==""}).map(function(t){return/^\*\*[^*]+\*\*$/.test(t)?{text:t.slice(2,-2),bold:!0}:{text:t,
bold:!1}})}var Jr=["phases","components","variants","choices","blocks","doc_texts","programs","open_questions","import_flags","library_rules"],kn=["program_components","pr\
ogram_overrides","criteria","script_uses","program_lessons","specifics","program_changes"],Gs=["lesson","script_use","criterion","specific","wording","block","i\
ntro","table_label","curriculum","family"],Ws=["form","lesson","script","coaching_session","curriculum_intro","instrument","standard","shared_section"];function Xr(e){
let n=new Set,t=[];for(let r of e){let o=r&&r.id!=null?"id:"+r.id:JSON.stringify(r);n.has(o)||(n.add(o),t.push(r))}return t}async function ct(e,n,t={}){let r=t.
limit||2e3,o=t.where||void 0,s=(u,m)=>e.query(n,u?{where:u,limit:r,order:m}:{limit:r,order:m}),i=await s(o,"created_at");if(!Array.isArray(i))throw new Error('R\
eading "'+n+'" returned no list.');if(i.length<r)return i;let c=t.splitBy;if(c&&c.values&&c.values.length&&!(o&&c.field in o)){let u=[];for(let m of c.values)u.
push(...await ct(e,n,{limit:r,where:Object.assign({},o,{[c.field]:m})}));return Xr(u)}let d=await s(o,"-created_at"),l=Xr(i.concat(d));if(l.length>=2*r)throw new Error(
'"'+n+'" holds more than '+2*r+" records, more than this page can read. Archive old records or ask for the page to read it in parts.");return l}async function ra(e,n,t=2e3){
let r={},o=0,s=Jr.length+kn.length,i=()=>{o++,n&&n(o/s)};await Promise.all(Jr.map(async d=>{let l=d==="blocks"?{field:"type",values:Ws}:d==="library_rules"?{field:"\
kind",values:Gs}:null;r[d]=await ct(e,d,l?{limit:t,splitBy:l}:{limit:t}),i()}));let c=(r.programs||[]).map(d=>d.key);return await Promise.all(kn.map(async d=>{r[d]=
await ct(e,d,{limit:t,splitBy:{field:"program",values:c}}),i()})),r}function Vs(e){if(e==null||e==="")return!0;if(Array.isArray(e))return e.length===0;if(typeof e==
"object"){if("amount"in e)return e.amount==null||e.amount==="";if("min"in e||"max"in e)return(e.min==null||e.min==="")&&(e.max==null||e.max==="")}return typeof e==
"number"?Number.isNaN(e):!1}function xn(e,n,t,r){let o=Object.assign({},n||{});return Vs(r)?(delete o[t.key],o):(o[t.key]={value:r,text:e.pgFormatValue(t,r)},o)}function aa(e,n,t,r){return t?e.pgValueText(n,t,r):""}function sa(e,n){let t=r=>String(r??"").toLowerCase().replace(/[^a-z0-9]+/g,"");return t(e)!==t(n)}function ut(e){
return/placeholder|to be set|set before launch|tbd/i.test(String(e||""))}function pt(e,n,t){if(t&&t.required&&!n)return e;let r=Object.assign({},e,{enabled:!!n});
return n&&!r.variant&&t&&t.variants&&t.variants.length&&(r.variant=t.variants[0]),r}function dt(e,n){let t={};return Object.keys(e.values||{}).forEach(r=>{r.indexOf(
n+"#")===0&&(t[r]=e.values[r])}),Object.assign({},e,{variant:n,values:t})}function ft(e,n){let t=(e.program_components||[]).slice(),r=t.findIndex(o=>o.program===
n.program&&o.component===n.component);return r>=0?t[r]=n:t.push(n),Object.assign({},e,{program_components:t})}function oa(e){return{program:e.program,component:e.
component,enabled:!!e.enabled,variant:e.variant||"",values:e.values||{},table_label:e.table_label||"",intro:e.intro||"",note:e.note||""}}function Qe(e){let n=new Map;
for(let t of e){let r=String(t).trim().toLowerCase();r&&!n.has(r)&&n.set(r,String(t).trim())}return Array.from(n.values())}function Sn(e,n){let t=e.byKey.programs[n];
return t?e.components.filter(r=>t.components[r.key]&&t.components[r.key].enabled&&t.components[r.key].variant):[]}function Cn(e,n,t,r){let o=Sn(n,r),s=n.byKey.programs[r],
i=o.map(u=>n.byKey.variants[s.components[u.key].variant]).filter(Boolean),c=u=>i.flatMap(m=>m.adds&&m.adds[u]||[]),d=[];try{d=e.pgUndecided(t,r)}catch{d=[]}let l=o.
reduce((u,m)=>{let f=s.components[m.key],p=n.byKey.variants[f.variant];return u+(p?p.choices.filter(v=>!n.byKey.choices[v].only_if_set&&!f.values[v]).length:0)},
0);return{componentsOn:o.length,componentsTotal:n.components.length,roles:Qe(c("roles")),forms:Qe(c("forms")),payments:c("payments").length,paymentNotes:c("paym\
ents"),lessons:(()=>{try{return Ke(e,t,r,"program_lessons").map(u=>u.role+":"+(u.lesson||u.title))}catch{return Qe(c("lessons"))}})(),undecided:d,unsetChoices:l,
variants:i}}function Zs(e,n){let t=String(n.location||""),r=t.match(/^(option|choice):([^:#]+)/);if(r){let s=r[2],i=e.byKey.variants[s];return[i?i.component:s.split(
".")[0]]}let o=t.match(/^block:(.+)$/);if(o){let s=e.byKey.blocks[o[1]];if(!s)return[];let i=(s.used_by||[]).map(c=>e.byKey.variants[c]?e.byKey.variants[c].component:
c);return Qe(i.filter(c=>e.byKey.components[c]))}return[]}function ia(e,n,t){let r={byComponent:{},general:[]};return(n.program_changes||[]).filter(o=>o.program===
t).slice().sort((o,s)=>(o.order||0)-(s.order||0)).forEach(o=>{let s=Zs(e,o);s.length||r.general.push(o),s.forEach(i=>{(r.byComponent[i]=r.byComponent[i]||[]).push(
o)})}),r}function En(e,n){let t=e.byKey.programs[n],r={byComponent:{},general:[]};return t&&e.openQuestions.filter(o=>o.status!=="settled"&&(o.programs.indexOf(
n)>=0||t.based_on&&o.programs.indexOf(t.based_on)>=0||t.copied_from&&o.programs.indexOf(t.copied_from)>=0)).forEach(o=>{o.components.length||r.general.push(o),o.
components.forEach(s=>{(r.byComponent[s]=r.byComponent[s]||[]).push(o)})}),r}function la(e,n){let t=e.byKey.programs[n],r={};if(!t)return r;let o=new Set(Object.
values(t.block_revisions||{}));return e.blocks.filter(s=>/^reconstructed/.test(String(s.status||""))&&(s.program===n||o.has(s.key))).forEach(s=>{Qe((s.used_by||
[]).map(c=>e.byKey.variants[c]?e.byKey.variants[c].component:c).filter(c=>e.byKey.components[c])).forEach(c=>{(r[c]=r[c]||[]).push(s)})}),r}function Mn(e,n){let t=n||
{},r=c=>(c.name+" "+(c.version||"")).trim(),o=e.copied_from&&e.copied_from!==e.based_on?e.copied_from:"",s=o?t[o]:null;if(s)return{kind:"copy",label:"Started fr\
om "+r(s),from:s};if(o)return{kind:"copy",label:"Started from another program",from:null};let i=e.based_on?t[e.based_on]:null;return i?{kind:"revision",label:"B\
ased on "+r(i),from:i}:e.status==="published"?{kind:"baseline",label:"Baseline, as imported",from:null}:{kind:"scratch",label:"Started from scratch",from:null}}
function mt(e){return!!(e&&e.host&&e.host.available)}var Ys="link-program";function Kr(e){return{program_id:e.key,program_name:e.name||"",program_version:e.version||
""}}async function ca(e,n){if(!mt(e))throw new Error("This page is not framed by an opportunity.");return await e.host.emit(Ys,Kr(n)),Kr(n)}function ua(e){return!!(e&&
e.page&&e.page.setParams)&&!(e.host&&e.host.available)}function pa(e,n){let t=(e.programs||[]).find(o=>o.key===n);if(t&&t.changed_on)return String(t.changed_on);
let r=t&&t.updated_at?t.updated_at:"";return kn.forEach(o=>(e[o]||[]).forEach(s=>{s.program===n&&s.updated_at&&s.updated_at>r&&(r=s.updated_at)})),r}function Xe(e=new Date){
return e.getFullYear()+"-"+String(e.getMonth()+1).padStart(2,"0")+"-"+String(e.getDate()).padStart(2,"0")}function da(e,n,t){let r=(e.programs||[]).find(o=>o.key===
n);return!r||r.id==null||r.changed_on===t?null:{action:"update_programs",record:r.id,input:{changed_on:t}}}function On(e){return String(e||"").toLowerCase().normalize(
"NFKD").replace(/[̀-ͯ]/g,"").replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"").slice(0,40)||"program"}function ht(e,n){let t=new Set((e.programs||[]).map(o=>o.
key)),r=On(n);if(!t.has(r))return r;for(let o=2;;o++)if(!t.has(r+"-"+o))return r+"-"+o}var Qs=["key","name","display_name","short_name","version","generated","r\
eplaces","prior_version","prior_apps","changed_on","status","published","coach_display_name","group_display_name","curriculum_title","curriculum","copied_from",
"based_on","block_revisions","summary","notes"];function fa(e,n,t,r){let o=r.key||ht(n,r.name),s=String(r.name||"").trim(),i=String(r.version||"v0.1").trim(),c=[];
if(r.fromKey){let d=(n.programs||[]).find(m=>m.key===r.fromKey);if(!d)throw new Error('There is no program "'+r.fromKey+'" to start from.');let l={};Qs.forEach(
m=>{d[m]!==void 0&&(l[m]=d[m])}),Object.assign(l,{key:o,name:s,display_name:s,short_name:s.split(/\s+/)[0],version:i,status:"draft",published:!1,generated:"",replaces:"",
changed_on:r.today||Xe(),copied_from:d.key,based_on:d.based_on||d.key,curriculum:d.curriculum||d.key,block_revisions:e.pgJson?e.pgJson(d.block_revisions,{}):d.block_revisions||
{},summary:s+" "+i+", started from "+d.name+" "+(d.version||"")+".",notes:""}),c.push({action:"create_programs",collection:"programs",input:l});let u=e.planProgramCopy(
n,d.key,{key:o});return kn.forEach(m=>(u[m]||[]).forEach(f=>c.push({action:"create_"+m,collection:m,input:f}))),{key:o,steps:c}}return c.push({action:"create_pr\
ograms",collection:"programs",input:{key:o,name:s,display_name:s,short_name:s.split(/\s+/)[0],version:i,status:"draft",published:!1,generated:"",replaces:"",changed_on:r.
today||Xe(),prior_version:"",prior_apps:"",coach_display_name:"Coach",group_display_name:"",curriculum_title:"",curriculum:"",copied_from:"",based_on:"",block_revisions:{},
summary:s+" "+i+", started from scratch.",notes:""}}),t.components.forEach(d=>{c.push({action:"create_program_components",collection:"program_components",input:{
program:o,component:d.key,enabled:!!d.required,variant:d.variants[0]||"",values:{},table_label:"",intro:"",note:""}})}),{key:o,steps:c}}var ea=200;async function ma(e,n,{
onProgress:t=()=>{}}={}){if(!e.length)return;let r=[{action:e[0].action,inputs:[e[0].input]}],o=new Map;e.slice(1).forEach(i=>o.set(i.action,(o.get(i.action)||[]).
concat([i.input]))),o.forEach((i,c)=>{for(let d=0;d<i.length;d+=ea)r.push({action:c,inputs:i.slice(d,d+ea)})});let s=0;for(let i of r)await n(i.action,i.inputs),
s+=i.inputs.length,t(s,e.length)}function Js(e,n,t,r={}){return e.buildStartRunPayload(n,t,{programId:r.programId!=null?r.programId:t,libraryVersion:r.libraryVersion||
""})}async function ha(e,n,t,r,o={}){let s=n&&n.host;if(!s||!s.available)return{emitted:!1,reason:"no-host"};let i=Js(e,t,r,o);return await s.emit("start-run",i),
{emitted:!0,payload:i}}function va(e,n){let t=On(n.name+" "+(n.version||"")),r=s=>s.kind==="program-json"?".json":".md",o=s=>s.kind==="program-json"?t+"-program":
t+"-"+s.kind;return e.documents.map(s=>({kind:s.kind,title:s.title,name:o(s)+r(s),mime:s.kind==="program-json"?"application/json":"text/markdown",text:s.markdown}))}
function ga({delay:e=700,onState:n=()=>{},now:t=()=>Date.now(),setTimer:r=setTimeout,clearTimer:o=clearTimeout}={}){let s=new Map,i=new Map,c=0,d=null,l=null,u=()=>n(
{pending:i.size,saving:c,error:d,savedAt:l});async function m(f){let p=i.get(f);if(i.delete(f),s.delete(f),!!p){c++,u();try{await p(),d=null,l=t()}catch(v){d=v&&
v.message||String(v)}finally{c--,u()}}}return{save(f,p){i.set(f,p),s.has(f)&&o(s.get(f)),s.set(f,r(()=>m(f),e)),u()},async flushAll(){await Promise.all(Array.from(
i.keys()).map(f=>(o(s.get(f)),m(f))))},state(){return{pending:i.size,saving:c,error:d,savedAt:l}}}}function oe(e,n){let t=e&&(e.message||e.error)||String(e||""),
r=n?"Could not "+n+". ":"";return/role|permission|forbidden|refused|403/i.test(t)?r+"You need the editor role on this app to change it.":/network|failed to fetch|timeout/i.
test(t)?r+"The connection to canopy dropped. Try again in a moment.":r+(t?t.replace(/^Error:\s*/,"").replace(/([^.])$/,"$1."):"Something went wrong.")}function ya(e,n){
return oe(e,"create the program").replace(/\s*Nothing was saved\.?$/,"")+(n?" Records made so far stay; ask an editor to remove them, or try again with another \
name.":" Nothing was saved.")}function _a(e){return e?{primary:{id:"start-run",label:"Start Build Run",icon:"rocket"},secondary:{id:"download-pack",label:"Downl\
oad Build Pack",icon:"download"}}:{primary:{id:"download-pack",label:"Download Build Pack",icon:"download"},secondary:{id:"how-builds-start",label:"How builds s\
tart",icon:"circle-help"}}}var ba="A build run starts from the opportunity's Program Design tab in ace-web, which opens this program there.",Xs="https://labs.co\
nnect.dimagi.com/ace/";function wa(e){let n=String(e&&e.ace_web_url||"").trim();return/^https:\/\//.test(n)?n:Xs}function ka(e){let t=(e&&e.components||[]).filter(l=>l.enabled&&l.pdd_module!==!1).map(l=>({component:l.name,labels:(l.choices||[]).filter(u=>!u.set).map(u=>u.label)})).
filter(l=>l.labels.length),r=t.reduce((l,u)=>l+u.labels.length,0),o=e&&e.undecided||[],s=l=>o.filter(u=>u.kind===l).length,c=[[r,"setting","left open"],[s("open\
-question"),"open question","in the library"],[s("reconstructed"),"wording","to confirm"],[s("placeholder"),"placeholder","to set"],[s("not-applied"),"change","\
not applied"]].filter(l=>l[0]).map(l=>W(l[0],l[1])+" "+l[2]),d=c.length>1?c.slice(0,-1).join(", ")+" and "+c[c.length-1]:c[0]||"";return{total:r+o.length,settings:t,
words:d.charAt(0).toUpperCase()+d.slice(1)}}function W(e,n,t){return e+" "+(e===1?n:t||n+"s")}var An="community-entry.walk#0/focus";function xa(e,n,t){return e.
pgFocus(n,t)}function Sa(e,n,t){return Object.assign({},e,{programs:(e.programs||[]).map(r=>r.key===n?Object.assign({},r,t):r)})}function vt(e){return(e.library_rules||
[]).filter(n=>n.kind==="curriculum").map(n=>({value:n.target,label:n.label||n.target,focus:n.focus||""}))}function Ca(e,n){if(!n)return{curriculum:"",curriculum_title:""};
if(n==="none")return{curriculum:"none",curriculum_title:""};let t=vt(e).find(r=>r.value===n);return{curriculum:n,curriculum_title:t?t.label:""}}function Ke(e,n,t,r){
return(e.pgResolve(n,t)[r]||[]).filter(s=>s.program===t).slice().sort((s,i)=>(Number(s.number!=null?s.number:s.order)||0)-(Number(i.number!=null?i.number:i.order)||
0))}function Ea(e,n,t){return(e[t]||[]).some(r=>r.program===n)}function gt(e,n,t,r,o={}){let s=(e[t]||[]).filter(d=>d.program!==n),i=(e[t]||[]).filter(d=>d.program===n).sort((d,l)=>(Number(d.number!=null?d.number:d.order)||
0)-(Number(l.number!=null?l.number:l.order)||0)),c=r.map((d,l)=>{let u=o[l]!=null?o[l]:i[l]&&i[l].id;return Object.assign({},d,{program:n},u!=null?{id:u}:{})});
return Object.assign({},e,{[t]:s.concat(c)})}var Ma=/\{criterion [^}]+\}/g,na=(e,n)=>{if(e==null||e==="")return n;if(typeof e=="string")try{return JSON.parse(e)}catch{
return n}return e},Ks=e=>e.replace(/[.*+?^${}()|[\]\\]/g,"\\$&");function eo(e,n){return(e.library_rules||[]).filter(t=>t.kind==="criterion"&&na(t.when,[]).indexOf(
n)>=0).sort((t,r)=>(t.order||0)-(r.order||0)).map(t=>{let r=na(t.extra,{});return{key:t.key,label:t.label,question:t.text,evidence:r.evidence||"",required:!!r.required,
alone_only:!!r.alone_only,thresholds:String(t.label).match(Ma)||[]}})}function Oa(e,n,t,r){let o=eo(n,r),s=Ke(e,n,t,"criteria");return o.map(i=>{let c=new RegExp(
"^"+Ks(i.label).replace(/\\\{criterion [^}]+\\\}/g,"(.+?)")+"$","s"),d=s.find(m=>c.test(String(m.criterion))),l=d?String(d.criterion).match(c):null,u=i.thresholds.
map((m,f)=>l&&l[f+1]!==m?l[f+1]:"");return Object.assign({},i,{included:!!d,requiredNow:d?!!d.required:i.required,values:u})})}function Aa(e,n){return n.filter(
t=>t.included).map((t,r)=>{let o=0,s=t.label.replace(Ma,i=>{let c=(t.values||[])[o++];return c&&String(c).trim()?String(c).trim():i});return{program:e,number:r+
1,criterion:s,question:t.question,evidence:t.evidence,required:!!t.requiredNow,alone_only:!!t.alone_only}})}function Pa(e,n,t,r,o){return Ke(e,n,t,"specifics").
map((s,i)=>({program:t,order:i+1,item:s.item,value:s.item===r?o:s.value}))}function yt(e){return/\{\{(coach|group|curriculum_title)\}\}/.test(String(e.value))}function Je(e,n="\
or"){let t=e.filter(Boolean);return t.length<=1?t.join(""):t.slice(0,-1).join(", ")+" "+n+" "+t[t.length-1]}function ta(e){let n=(e.options||[]).map(t=>t.label);
switch(e.kind){case"single_select":return n.length?"Pick one: "+Je(n)+".":"Pick one option.";case"multi_select":return n.length?"Pick any of: "+Je(n,"and")+".":
"Pick any that apply.";case"yes_no":return n.length?"Choose "+Je(n)+".":"Choose yes or no.";case"number":return e.range?"A range: a number from and a number to.":
"A number.";case"money":return"An amount of money, with its currency.";default:return"Words the documents print as written."}}function ye(e){let n=String(e||"").
trim();return n?/[.!?)"]$/.test(n)?n:n+".":""}function Ta(e,n){let t=[],r=String(e.explain||"").trim(),o=String(e.help||"").trim(),s=[];r?(t.push(ye(r)),s.push(
o?ye(o):ta(e))):t.push(o?ye(o):ta(e)),e.typing_note&&t.push(ye(e.typing_note)),e.unit&&s.push("Unit: "+e.unit+"."),e.range&&s.push("Set as a range: from and to."),
e.kind==="money"&&e.currency&&s.push("Currency: "+e.currency+"."),e.default!=null&&e.default!==""?s.push("Default: "+(typeof e.default=="object"?JSON.stringify(
e.default):String(e.default))+"."):s.push('If you leave it unset, the design doc marks it "To decide" and ACE lists it for you to confirm.'),e.only_if_set&&s.push(
"Printed in the design doc only when this program sets it.");let i=[["Key",e.key],["Kind",e.kind]];return n&&i.push(["Part of",n.name+" ("+n.key+")"]),e.explain_source&&
i.push(["Explained from",e.explain_source]),{title:e.label,lines:t.filter(Boolean),quiet:s.filter(Boolean).join(" "),reference:i}}function _t(e){let n=[];e.purpose&&
n.push(ye(e.purpose)),e.description&&e.description.trim()!==String(e.purpose||"").trim()&&n.push(ye(e.description)),e.required&&e.required_basis&&n.push("Always\
 on: "+ye(e.required_basis)),n.length||n.push(e.name+".");let t=[["Key",e.key]];return e.code&&t.push(["Code",e.code]),e.pdd_name&&e.pdd_name!==e.name&&t.push([
"PDD name",e.pdd_name]),{title:e.name,lines:n,reference:t}}function no(e){let n=e&&e.adds||{},t=[];return(n.forms||[]).length&&t.push(W(n.forms.length,"form")),
(n.lessons||[]).length&&t.push(W(n.lessons.length,"lesson")),(n.roles||[]).length&&t.push("roles: "+n.roles.join(", ")),t.join(" · ")}function Pn(e){let n=[];e.
when_to_choose&&n.push("When to choose it: "+ye(e.when_to_choose)),e.summary&&n.push(ye(e.summary));let t=no(e);t&&n.push("Adds "+t+"."),n.length||n.push(e.name+
".");let r=[["Key",e.key]];e.status&&r.push(["Status",e.status]);let o=e.adds&&e.adds.forms||[];return o.length&&r.push(["Forms",o.join(", ")]),{title:e.name,lines:n,
reference:r}}var en={coach:{title:"Coach Role",lines:["The name every form, lesson and message uses for the coach role, for example Coach or Mentor."],reference:[
["Field","coach_display_name"]]},group:{title:"Group Name",lines:["What the app calls a savings group, for example farmer group or Business Savings Group."],reference:[
["Field","group_display_name"]]},focus:{title:"Focus",lines:["Where Smallholder Seasonal and Kaduna-adjacent word a thing differently (scripts, some form wordin\
g, section 5), the library uses the wording that matches the focus.","The same setting as the walk's Focus."],reference:[["Choice","community-entry.walk#0/focus"]]},
curriculum:{title:"Curriculum",lines:["The session guides group sessions and home visits follow. Default: the one that matches the focus.","Needs Group sessions\
 or Individual coaching."],reference:[["Field","curriculum"]]}};var bt={link:'<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" /><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />',
map:'<path d="M14.106 5.553a2 2 0 0 0 1.788 0l3.659-1.83A1 1 0 0 1 21 4.619v12.764a1 1 0 0 1-.553.894l-4.553 2.277a2 2 0 0 1-1.788 0l-4.212-2.106a2 2 0 0 0-1.78\
8 0l-3.659 1.83A1 1 0 0 1 3 19.381V6.618a1 1 0 0 1 .553-.894l4.553-2.277a2 2 0 0 1 1.788 0z" /><path d="M15 5.764v15" /><path d="M9 3.236v15" />',house:'<path d\
="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8" /><path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 \
1-2-2z" />',search:'<circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" />',"clipboard-check":'<rect width="8" height="4" x="8" y="2" rx="1" ry="1" /><path\
 d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" /><path d="m9 14 2 2 4-4" />',users:'<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-\
4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" />',"user-plus":'<path d="M16 21v-2a4 4 0 0 0-\
4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><line x1="19" x2="19" y1="8" y2="14" /><line x1="22" x2="16" y1="11" y2="11" />',"id-card":'<path d="M16 \
10h2" /><path d="M16 14h2" /><path d="M6.17 15a3 3 0 0 1 5.66 0" /><circle cx="9" cy="11" r="2" /><rect x="2" y="5" width="20" height="14" rx="2" />',wallet:'<p\
ath d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1" /><path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0\
 1-1v-4" />',"piggy-bank":'<path d="M19 5c-1.5 0-2.8 1.4-3 2-3.5-1.5-11-.3-11 5 0 1.8 0 3 2 4.5V20h4v-2h3v2h4v-4c1-.5 1.7-1 2-2h2v-4h-2c0-1-.5-1.5-1-2V5z" /><pa\
th d="M2 9v1c0 1.1.9 2 2 2h1" /><path d="M16 11h.01" />',handshake:'<path d="m11 17 2 2a1 1 0 1 0 3-3" /><path d="m14 14 2.5 2.5a1 1 0 1 0 3-3l-3.88-3.88a3 3 0 \
0 0-4.24 0l-.88.88a1 1 0 1 1-3-3l2.81-2.81a5.79 5.79 0 0 1 7.06-.87l.47.28a2 2 0 0 0 1.42.25L21 4" /><path d="m21 3 1 11h-2" /><path d="M3 3 2 14l6.5 6.5a1 1 0 \
1 0 3-3" /><path d="M3 4h8" />',sprout:'<path d="M7 20h10" /><path d="M10 20c5.5-2.5.8-6.4 3-10" /><path d="M9.5 9.4c1.1.8 1.8 2.2 2.3 3.7-2 .4-3.5.4-4.8-.3-1.2\
-.6-2.3-1.9-3-4.2 2.8-.5 4.4 0 5.5.8z" /><path d="M14.1 6a7 7 0 0 0-1.1 4c1.9-.1 3.3-.6 4.3-1.4 1-1 1.6-2.3 1.7-4.6-2.7.1-4 1-4.9 2z" />',calendar:'<path d="M8 \
2v4" /><path d="M16 2v4" /><rect width="18" height="18" x="3" y="4" rx="2" /><path d="M3 10h18" />',gift:'<rect x="3" y="8" width="18" height="4" rx="1" /><path\
 d="M12 8v13" /><path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7" /><path d="M7.5 8a2.5 2.5 0 0 1 0-5A4.8 8 0 0 1 12 8a4.8 8 0 0 1 4.5-5 2.5 2.5 0 0 1 0 5" />',
"message-circle":'<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z" />',activity:'<path d="M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.2\
5 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2" />',"chart-column":'<path d="M3 3v16a2 2 0 0 0 2 2h16" /><path d="M18 17V9" /><path d="M13 17V5" /><path d="M8 17v\
-3" />',award:'<path d="m15.477 12.89 1.515 8.526a.5.5 0 0 1-.81.47l-3.58-2.687a1 1 0 0 0-1.197 0l-3.586 2.686a.5.5 0 0 1-.81-.469l1.514-8.526" /><circle cx="12\
" cy="8" r="6" />',eye:'<path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0" /><circle cx="12" cy="12\
" r="3" />',"hand-heart":'<path d="M11 14h2a2 2 0 1 0 0-4h-3c-.6 0-1.1.2-1.4.6L3 16" /><path d="m7 20 1.6-1.4c.3-.4.8-.6 1.4-.6h4c1.1 0 2.1-.4 2.8-1.2l4.6-4.4a2\
 2 0 0 0-2.75-2.91l-4.2 3.9" /><path d="m2 15 6 6" /><path d="M19.5 8.5c.7-.7 1.5-1.6 1.5-2.7A2.73 2.73 0 0 0 16 4a2.78 2.78 0 0 0-5 1.8c0 1.2.8 2 1.5 2.8L16 12\
Z" />',"trending-up":'<polyline points="22 7 13.5 15.5 8.5 10.5 2 17" /><polyline points="16 7 22 7 22 13" />',check:'<path d="M20 6 9 17l-5-5" />',"chevron-dow\
n":'<path d="m6 9 6 6 6-6" />',"chevron-right":'<path d="m9 18 6-6-6-6" />',"chevron-left":'<path d="m15 18-6-6 6-6" />',plus:'<path d="M5 12h14" /><path d="M12\
 5v14" />',download:'<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" x2="12" y1="15" y2="3" />',play:'\
<polygon points="6 3 20 12 6 21 6 3" />',"file-text":'<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" /><path d="M14 2v4a2 2 0 0 0 2 2h4" /\
><path d="M10 9H8" /><path d="M16 13H8" /><path d="M16 17H8" />',"book-open":'<path d="M12 7v14" /><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 \
4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z" />',x:'<path d="M18 6 6 18" /><path d="m6 6 12 12" />',lock:'<rect width="18" he\
ight="11" x="3" y="11" rx="2" ry="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" />',info:'<circle cx="12" cy="12" r="10" /><path d="M12 16v-4" /><path d="M12 8h.01" /\
>',"triangle-alert":'<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" /><path d="M12 9v4" /><path d="M12 17h.01" />',"circle-h\
elp":'<circle cx="12" cy="12" r="10" /><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" /><path d="M12 17h.01" />',"list-filter":'<path d="M3 6h18" /><path d="M7 \
12h10" /><path d="M10 18h4" />',layers:'<path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z" /\
><path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65" /><path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65" />',package:'<path d="M11 21.73a2 2 0 0 0 2 0l7\
-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73z" /><path d="M12 22V12" /><path d="m3.3 7 7.703 4.734a2 2 0 0 0 1\
.994 0L20.7 7" /><path d="m7.5 4.27 9 5.15" />',"list-checks":'<path d="m3 17 2 2 4-4" /><path d="m3 7 2 2 4-4" /><path d="M13 6h8" /><path d="M13 12h8" /><path\
 d="M13 18h8" />',"arrow-left":'<path d="m12 19-7-7 7-7" /><path d="M19 12H5" />',"arrow-right":'<path d="M5 12h14" /><path d="m12 5 7 7-7 7" />',pencil:'<path \
d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z" /><path d="m15 5 4 4" />',"\
loader-circle":'<path d="M21 12a9 9 0 1 1-6.219-8.56" />',history:'<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" /><path d="M3 3v5h5" /><path d="M\
12 7v5l4 2" />',copy:'<rect width="14" height="14" x="8" y="8" rx="2" ry="2" /><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />',braces:'<pa\
th d="M8 3H7a2 2 0 0 0-2 2v5a2 2 0 0 1-2 2 2 2 0 0 1 2 2v5c0 1.1.9 2 2 2h1" /><path d="M16 21h1a2 2 0 0 0 2-2v-5c0-1.1.9-2 2-2a2 2 0 0 1-2-2V5a2 2 0 0 0-2-2h-1"\
 />',"graduation-cap":'<path d="M21.42 10.922a1 1 0 0 0-.019-1.838L12.83 5.18a2 2 0 0 0-1.66 0L2.6 9.08a1 1 0 0 0 0 1.832l8.57 3.908a2 2 0 0 0 1.66 0z" /><path \
d="M22 10v6" /><path d="M6 12.5V16a6 3 0 0 0 12 0v-3.5" />',"layout-grid":'<rect width="7" height="7" x="3" y="3" rx="1" /><rect width="7" height="7" x="14" y="\
3" rx="1" /><rect width="7" height="7" x="14" y="14" rx="1" /><rect width="7" height="7" x="3" y="14" rx="1" />',library:'<path d="m16 6 4 14" /><path d="M12 6v\
14" /><path d="M8 8v12" /><path d="M4 4v16" />',"file-json":'<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" /><path d="M14 2v4a2 2 0 0 0 2\
 2h4" /><path d="M10 12a1 1 0 0 0-1 1v1a1 1 0 0 1-1 1 1 1 0 0 1 1 1v1a1 1 0 0 0 1 1" /><path d="M14 18a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1 1 1 0 0 1-1-1v-1a1 1 0 0 0\
-1-1" />',clock:'<circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" />',"circle-check":'<circle cx="12" cy="12" r="10" /><path d="m9 12 2 2 4-\
4" />',"git-compare":'<circle cx="18" cy="18" r="3" /><circle cx="6" cy="6" r="3" /><path d="M13 6h3a2 2 0 0 1 2 2v7" /><path d="M11 18H8a2 2 0 0 1-2-2V9" />',"\
file-stack":'<path d="M21 7h-3a2 2 0 0 1-2-2V2" /><path d="M21 6v6.5c0 .8-.7 1.5-1.5 1.5h-7c-.8 0-1.5-.7-1.5-1.5v-9c0-.8.7-1.5 1.5-1.5H17Z" /><path d="M7 8v8.8c\
0 .3.2.6.4.8.2.2.5.4.8.4H15" /><path d="M3 12v8.8c0 .3.2.6.4.8.2.2.5.4.8.4H11" />',"scroll-text":'<path d="M15 12h-5" /><path d="M15 8h-5" /><path d="M19 17V5a2\
 2 0 0 0-2-2H4" /><path d="M8 21h12a2 2 0 0 0 2-2v-1a1 1 0 0 0-1-1H11a1 1 0 0 0-1 1v1a2 2 0 1 1-4 0V5a2 2 0 1 0-4 0v2a1 1 0 0 0 1 1h3" />',"clipboard-list":'<re\
ct width="8" height="4" x="8" y="2" rx="1" ry="1" /><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" /><path d="M12 11h4" /><p\
ath d="M12 16h4" /><path d="M8 11h.01" /><path d="M8 16h.01" />',ruler:'<path d="M21.3 15.3a2.4 2.4 0 0 1 0 3.4l-2.6 2.6a2.4 2.4 0 0 1-3.4 0L2.7 8.7a2.41 2.41 0\
 0 1 0-3.4l2.6-2.6a2.41 2.41 0 0 1 3.4 0Z" /><path d="m14.5 12.5 2-2" /><path d="m11.5 9.5 2-2" /><path d="m8.5 6.5 2-2" /><path d="m17.5 15.5 2-2" />',"book-ma\
rked":'<path d="M10 2v8l3-3 3 3V2" /><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H19a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H6.5a1 1 0 0 1 0-5H20" />',"messages-square":'<pa\
th d="M14 9a2 2 0 0 1-2 2H6l-4 4V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2z" /><path d="M18 9h2a2 2 0 0 1 2 2v11l-4-4h-6a2 2 0 0 1-2-2v-1" />',"circle-dot":'<circle cx="1\
2" cy="12" r="10" /><circle cx="12" cy="12" r="1" />',rocket:'<path d="M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09z\
" /><path d="m12 15-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2z" /><path d="M9 12H4s.55-3.03 2-4c1.62-1.08 5 0 5 0"\
 /><path d="M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5" />',"external-link":'<path d="M15 3h6v6" /><path d="M10 14 21 3" /><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 \
0 1-2-2V8a2 2 0 0 1 2-2h6" />',"sliders-horizontal":'<line x1="21" x2="14" y1="4" y2="4" /><line x1="10" x2="3" y1="4" y2="4" /><line x1="21" x2="12" y1="12" y2\
="12" /><line x1="8" x2="3" y1="12" y2="12" /><line x1="21" x2="16" y1="20" y2="20" /><line x1="12" x2="3" y1="20" y2="20" /><line x1="14" x2="14" y1="2" y2="6"\
 /><line x1="8" x2="8" y1="10" y2="14" /><line x1="16" x2="16" y1="18" y2="22" />',hammer:'<path d="m15 12-8.373 8.373a1 1 0 1 1-3-3L12 9" /><path d="m18 15 4-4\
" /><path d="m21.5 11.5-1.914-1.914A2 2 0 0 1 19 8.172V7l-2.26-2.26a6 6 0 0 0-4.202-1.756L9 2.96l.92.82A6.18 6.18 0 0 1 12 8.4V10l2 2h1.172a2 2 0 0 1 1.414.586L\
18.5 14.5" />',"shield-check":'<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 \
1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" /><path d="m9 12 2 2 4-4" />',"folder-open":'<path d="m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a\
2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2" />',"circle-alert":'<circle cx="12" cy="12"\
 r="10" /><line x1="12" x2="12" y1="8" y2="12" /><line x1="12" x2="12.01" y1="16" y2="16" />',sparkle:'<path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5\
.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-\
1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z" />'},za={"home-search":"house","bar-chart":"chart-column"};function T({name:e,size:n=16,class:t,label:r}){let o=za[e]||e,s=bt[o]||bt["circle-dot"];return a("svg",{class:"icon "+(t||""),width:n,height:n,viewBox:"0 0 24 2\
4",fill:"none",stroke:"currentColor","stroke-width":"2","stroke-linecap":"round","stroke-linejoin":"round","aria-hidden":r?void 0:"true",role:r?"img":void 0,"ar\
ia-label":r,dangerouslySetInnerHTML:{__html:s}})}function G({variant:e="secondary",size:n="md",icon:t,iconRight:r,children:o,class:s,busy:i,...c}){return a("but\
ton",{type:"button",class:`btn btn-${e} btn-${n} ${s||""}`,disabled:i||c.disabled,...c},i?a(T,{name:"loader-circle",class:"spin"}):t?a(T,{name:t}):null,o?a("spa\
n",null,o):null,r?a(T,{name:r}):null)}function zn({checked:e,onChange:n,disabled:t,label:r,locked:o}){return a("button",{type:"button",role:"switch","aria-check\
ed":e?"true":"false","aria-label":r,class:"switch"+(e?" on":"")+(o?" locked":""),disabled:t,onClick:()=>!t&&n(!e)},a("span",{class:"switch-thumb"},o?a(T,{name:"\
lock",size:10}):null))}function ne({tone:e="neutral",icon:n,children:t,title:r,class:o}){return a("span",{class:`badge badge-${e} ${o||""}`,title:r},n?a(T,{name:n,
size:12}):null,t)}function Ln({options:e,value:n,onChange:t,disabled:r,label:o,columns:s}){let i=me([]),c=Math.max(0,e.findIndex(l=>l.value===n)),d=(l,u)=>{let m=l.
key==="ArrowRight"||l.key==="ArrowDown"?1:l.key==="ArrowLeft"||l.key==="ArrowUp"?-1:0;if(!m)return;l.preventDefault();let f=(u+m+e.length)%e.length;r||t(e[f].value),
i.current[f]&&i.current[f].focus()};return a("div",{class:"option-cards",role:"radiogroup","aria-label":o,style:s?{gridTemplateColumns:`repeat(${s}, minmax(0, 1\
fr))`}:null},e.map((l,u)=>{let m=l.value===n,f=a("button",{type:"button",role:"radio","aria-checked":m?"true":"false",tabIndex:u===c?0:-1,ref:p=>{i.current[u]=p},
class:"option-card"+(m?" selected":""),disabled:r,onClick:()=>t(l.value),onKeyDown:p=>d(p,u)},a("span",{class:"option-card-head"},a("span",{class:"radio-dot","a\
ria-hidden":"true"}),a("span",{class:"option-card-title"},l.label),l.badge),l.description?a("span",{class:"option-card-desc"},l.description):null,l.meta?a("span",
{class:"option-card-meta"},l.meta):null);return l.info?a("div",{class:"option-card-wrap"},f,l.info):f}))}function nn({options:e,value:n,onChange:t,disabled:r,label:o,
size:s}){return a("div",{class:"segmented"+(s==="sm"?" segmented-sm":""),role:"radiogroup","aria-label":o},e.map(i=>a("button",{type:"button",role:"radio","aria\
-checked":i.value===n?"true":"false",disabled:r,class:"seg"+(i.value===n?" on":""),title:i.title,onClick:()=>t(i.value),onKeyDown:c=>{let d=e.findIndex(l=>l.value===
n);if(c.key==="ArrowRight"||c.key==="ArrowLeft"){c.preventDefault();let l=(d+(c.key==="ArrowRight"?1:-1)+e.length)%e.length;t(e[l].value);let u=c.currentTarget.
parentNode.children[l];u&&u.focus()}}},i.icon?a(T,{name:i.icon,size:14}):null,i.label,i.count!=null?a("span",{class:"seg-count"},i.count):null)))}function La({options:e,
values:n,onChange:t,disabled:r,label:o}){let s=new Set(n||[]);return a("div",{class:"chips",role:"group","aria-label":o},e.map(i=>{let c=s.has(i.value);return a(
"button",{type:"button",class:"chip"+(c?" on":""),"aria-pressed":c?"true":"false",disabled:r,onClick:()=>{let d=e.map(l=>l.value).filter(l=>l===i.value?!c:s.has(
l));t(d)}},c?a(T,{name:"check",size:12}):null,i.label)}))}function le({value:e,onCommit:n,placeholder:t,disabled:r,id:o,multiline:s,ariaLabel:i,type:c="text",prefix:d,
suffix:l,class:u,...m}){let[f,p]=B(e==null?"":String(e));ie(()=>{p(e==null?"":String(e))},[e]);let b={id:o,value:f,placeholder:t,disabled:r,"aria-label":i,class:"\
input-el",onInput:h=>p(h.currentTarget.value),onBlur:()=>{f!==(e==null?"":String(e))&&n(f)},onKeyDown:h=>{h.key==="Enter"&&!s&&h.currentTarget.blur(),h.key==="E\
scape"&&p(e==null?"":String(e))},...m};return a("div",{class:"input"+(r?" disabled":"")+(s?" input-multi":"")+" "+(u||"")},d?a("span",{class:"input-affix"},d):null,
s?a("textarea",{rows:3,...b}):a("input",{type:c,...b}),l?a("span",{class:"input-affix"},l):null)}function Dn({value:e,options:n,onChange:t,disabled:r,id:o,placeholder:s,
ariaLabel:i}){return a("div",{class:"select"+(r?" disabled":"")},a("select",{id:o,value:e==null?"":String(e),disabled:r,"aria-label":i,onChange:c=>t(c.currentTarget.
value)},a("option",{value:""},s||"Not set"),n.map(c=>a("option",{value:String(c.value)},c.label))),a(T,{name:"chevron-down",size:16,class:"select-caret"}))}function In({
tabs:e,value:n,onChange:t,label:r}){return a("div",{class:"tabs",role:"tablist","aria-label":r},e.map(o=>a("button",{type:"button",role:"tab","aria-selected":o.
value===n?"true":"false",class:"tab"+(o.value===n?" on":"")+(o.muted?" tab-muted":""),tabIndex:o.value===n?0:-1,onClick:()=>t(o.value),onKeyDown:s=>{if(s.key!==
"ArrowRight"&&s.key!=="ArrowLeft")return;s.preventDefault();let c=(e.findIndex(l=>l.value===n)+(s.key==="ArrowRight"?1:-1)+e.length)%e.length;t(e[c].value);let d=s.
currentTarget.parentNode.children[c];d&&d.focus()}},o.icon?a(T,{name:o.icon,size:15}):null,o.label,o.count!=null?a("span",{class:"tab-count"},o.count):null)))}function Da(e,n){
ie(()=>{if(!e)return;let t=r=>{r.key==="Escape"&&n()};return document.addEventListener("keydown",t),()=>document.removeEventListener("keydown",t)},[e,n])}function Ia(e,n){
ie(()=>{if(!e||!n.current)return;let t=document.activeElement,r=n.current.querySelector("[data-autofocus]")||n.current.querySelector("button, input, select, tex\
tarea, [tabindex]");return r&&r.focus(),()=>{t&&t.focus&&t.focus()}},[e])}function tn({open:e,onClose:n,title:t,subtitle:r,children:o,footer:s,width:i}){let c=me(
null);return Da(e,n),Ia(e,c),e?a("div",{class:"overlay",onClick:d=>{d.target===d.currentTarget&&n()}},a("aside",{class:"drawer",role:"dialog","aria-modal":"true",
"aria-label":typeof t=="string"?t:"Details",ref:c,style:i?{width:i}:null},a("header",{class:"drawer-head"},a("div",{class:"drawer-titles"},r?a("div",{class:"dra\
wer-sub"},r):null,a("h2",{class:"drawer-title"},t)),a(G,{variant:"ghost",size:"sm",icon:"x","aria-label":"Close",onClick:n})),a("div",{class:"drawer-body"},o),s?
a("footer",{class:"drawer-foot"},s):null)):null}var to=0;function de({info:e,label:n}){let[t,r]=B(!1),[o,s]=B(null),i=me(null),c=me(null),d=me("info-"+ ++to).current,
l=()=>{let m=i.current&&i.current.getBoundingClientRect();if(!m)return;let f=Math.min(320,window.innerWidth-16),p=Math.max(8,Math.min(m.left+m.width/2-24,window.
innerWidth-f-8)),v=m.bottom+6,b=c.current?c.current.offsetHeight:160,h=v+b>window.innerHeight-8&&m.top-b-6>8?m.top-b-6:v;s({left:p,top:h,width:f})};if(ie(()=>{if(!t)
return;l();let m=requestAnimationFrame(l),f=v=>{c.current&&!c.current.contains(v.target)&&i.current&&!i.current.contains(v.target)&&r(!1)},p=v=>{v.key==="Escape"&&
(v.stopPropagation(),r(!1),i.current&&i.current.focus())};return document.addEventListener("mousedown",f),document.addEventListener("keydown",p,!0),window.addEventListener(
"scroll",l,!0),window.addEventListener("resize",l),()=>{cancelAnimationFrame(m),document.removeEventListener("mousedown",f),document.removeEventListener("keydow\
n",p,!0),window.removeEventListener("scroll",l,!0),window.removeEventListener("resize",l)}},[t]),!e)return null;let u=n||e.title;return a("span",{class:"info"},
a("button",{type:"button",class:"info-btn"+(t?" on":""),ref:i,"aria-label":"About "+u,"aria-expanded":t?"true":"false","aria-controls":d,onClick:m=>{m.preventDefault(),
m.stopPropagation(),r(!t)}},a(T,{name:"info",size:13})),t?a("div",{class:"info-pop",id:d,role:"dialog","aria-label":u,ref:c,onClick:m=>m.stopPropagation(),style:o?
{left:o.left+"px",top:o.top+"px",width:o.width+"px"}:{visibility:"hidden"}},a("div",{class:"info-title"},e.title),e.lines.map(m=>a("p",{class:"info-line"},m)),e.
quiet?a("p",{class:"info-quiet"},e.quiet):null,e.reference&&e.reference.length?a("details",{class:"info-ref"},a("summary",null,"Reference"),a("dl",null,e.reference.
map(([m,f])=>a(ee,null,a("dt",null,m),a("dd",null,f))))):null):null)}function wt({open:e,onClose:n,title:t,children:r,footer:o,width:s}){let i=me(null);return Da(
e,n),Ia(e,i),e?a("div",{class:"overlay overlay-center",onClick:c=>{c.target===c.currentTarget&&n()}},a("div",{class:"modal",role:"dialog","aria-modal":"true","a\
ria-label":t,ref:i,style:s?{width:s}:null},a("header",{class:"modal-head"},a("h2",{class:"modal-title"},t),a(G,{variant:"ghost",size:"sm",icon:"x","aria-label":"\
Close",onClick:n})),a("div",{class:"modal-body"},r),o?a("footer",{class:"modal-foot"},o):null)):null}function _e({tone:e="info",icon:n,title:t,children:r,action:o}){
return a("div",{class:"callout callout-"+e,role:e==="error"?"alert":void 0},a(T,{name:n||(e==="warning"?"triangle-alert":e==="error"?"circle-alert":e==="success"?
"circle-check":"info"),size:18,class:"callout-icon"}),a("div",{class:"callout-text"},t?a("div",{class:"callout-title"},t):null,r?a("div",{class:"callout-body"},
r):null),o?a("div",{class:"callout-action"},o):null)}function ja({label:e}){return a("span",{class:"spinner",role:"status"},a(T,{name:"loader-circle",class:"spi\
n",size:18}),e?a("span",null,e):null)}function jn({icon:e="search",title:n,children:t,action:r}){return a("div",{class:"empty"},a("span",{class:"empty-icon"},a(
T,{name:e,size:22})),a("div",{class:"empty-title"},n),t?a("div",{class:"empty-body"},t):null,r)}var ro=0,Tn=new Set,Ae=[];function se(e,n="error"){let t=++ro;Ae=
Ae.concat([{id:t,text:e,tone:n}]),Tn.forEach(r=>r(Ae)),setTimeout(()=>Ba(t),n==="error"?8e3:4e3)}function Ba(e){Ae=Ae.filter(n=>n.id!==e),Tn.forEach(n=>n(Ae))}function kt(){
let[e,n]=B(Ae);return ie(()=>(Tn.add(n),()=>Tn.delete(n)),[]),a("div",{class:"toasts","aria-live":"polite"},e.map(t=>a("div",{class:"toast toast-"+t.tone,key:t.
id},a(T,{name:t.tone==="error"?"circle-alert":"circle-check",size:18}),a("span",null,t.text),a("button",{type:"button",class:"toast-x","aria-label":"Dismiss",onClick:()=>Ba(
t.id)},a(T,{name:"x",size:14})))))}function Ra(e){if(!e)return"";let n=String(e).match(/^(\d{4})-(\d{2})-(\d{2})$/),t=n?new Date(Number(n[1]),Number(n[2])-1,Number(
n[3])):new Date(e);return Number.isNaN(t.getTime())?"":t.toLocaleDateString("en-GB",{day:"numeric",month:"short",year:"numeric"})}function Be({ctx:e}){return a("div",{class:"page-meta"},a("span",{title:e.isEditor?"You can change the library and programs.":"You can read everything and try s\
ettings; only editors save them."},a(T,{name:e.isEditor?"pencil":"eye",size:12}),e.isEditor?"You can edit":"Read only"),e.libraryVersion?a("span",{class:"page-m\
eta-sep","aria-hidden":"true"},"·"):null,e.libraryVersion?a("span",{title:"The library version a build records"},"Library ",e.libraryVersion):null)}function ao(e,n){let t=e.key,r=0;for(;n[t]&&n[t].based_on&&r++<10;)t=n[t].based_on;return t}function so(e,n){let t=En(e,n),r=new Set(t.general.map(o=>o.key));return Object.
values(t.byComponent).forEach(o=>o.forEach(s=>r.add(s.key))),r.size}function oo({lib:e,program:n}){return a("div",{class:"meter","aria-hidden":"true"},e.phases.
flatMap((t,r)=>t.components.map((o,s)=>{let i=e.byKey.components[o],c=n.components[o],d=c&&c.enabled&&c.variant;return a("span",{class:"meter-seg"+(d?" on":"")+
(r&&!s?" gap":""),title:i.name+(d?": on":": off")})})))}function io({ctx:e,program:n,latest:t}){let{lib:r,records:o}=e,s=Sn(r,n.key).length,i=(o.program_changes||
[]).filter(p=>p.program===n.key).length,c=Mn(n,r.byKey.programs),d=c.kind==="revision"?c.from:null,l=so(r,n.key),u=pa(o,n.key),m=n.status!=="published",f=e.framed&&
e.linked===n.key;return a("article",{class:"program-card"+(t?" latest":"")+(f?" linked":"")},a("header",{class:"program-card-head"},a("div",null,a("div",{class:"\
program-card-titles"},a("h3",{class:"program-card-name"},n.name),a("span",{class:"version"},n.version)),a("div",{class:"program-card-sub"},f?a(ne,{tone:"success",
icon:"circle-check"},"This opportunity's program"):null,t?a(ne,{tone:"brand",icon:"sparkle"},"Latest"):null,a(ne,{tone:m?"info":"success"},m?"Draft":"Published"),
a("span",{class:"muted-sm"},c.label)))),a("div",{class:"program-card-meter"},a("div",{class:"meter-label"},a("strong",null,s)," of ",r.components.length," compo\
nents on"),a(oo,{lib:r,program:n})),a("dl",{class:"program-card-stats"},a("div",null,a("dt",null,"Still to decide"),a("dd",{class:l?"warn":""},l," open question",
l===1?"":"s")),a("div",null,a("dt",null,d?"Changes since "+d.version:"Changes"),a("dd",null,d?i:c.kind==="baseline"?"None, baseline":"None yet")),a("div",null,a(
"dt",null,"Last changed"),a("dd",null,u?Ra(u):n.generated||"Not recorded"))),a("footer",{class:"program-card-foot"},e.framed&&!f&&e.isEditor?a(G,{variant:"prima\
ry",icon:"link",onClick:()=>e.useProgram(n)},"Use This Program"):null,a(G,{variant:e.framed?f?"primary":"secondary":t?"primary":"secondary",icon:"sliders-horizo\
ntal",onClick:()=>e.go("program",{program:n.key})},"Open Builder"),a(G,{variant:"ghost",icon:"file-text",onClick:()=>e.go("program",{program:n.key,view:"preview",
doc:"pdd"})},"Preview Docs")))}function lo({ctx:e,open:n,onClose:t,fromKey:r}){let{lib:o,records:s}=e,i=o.programs.slice().sort((M,w)=>(w.status!=="published")-
(M.status!=="published")||M.name.localeCompare(w.name)),[c,d]=B(""),[l,u]=B("v0.1"),[m,f]=B(r||i[0]&&i[0].key||""),[p,v]=B(null),[b,h]=B(null),[g,k]=B(null),_=c.
trim()?ht(s,c):"",z=i.map(M=>({value:M.key,label:M.name+" "+M.version,description:Sn(o,M.key).length+" components on. "+(M.status==="published"?"Published basel\
ine.":"Latest draft.")})).concat([{value:"",label:"From scratch",description:"Only the always-on components switched on; you choose the rest. Lessons, scripts, \
criteria and wording follow from your choices."}]);async function E(){if(h(null),!c.trim()){h("Give the program a name.");return}let M;try{M=fa(e.G,s,o,{name:c,
version:l,fromKey:m||null})}catch(C){h(oe(C));return}v({done:0,total:M.steps.length});let w=0;try{if(await ma(M.steps,e.createMany,{onProgress:(C,P)=>{w=C,v({done:C,
total:P})}}),e.framed){v(null),k({key:M.key,name:c.trim(),version:l});return}se(c.trim()+" is ready.","success"),e.go("program",{program:M.key})}catch(C){v(null),
h(ya(C,w>0))}}return g?a(wt,{open:n,onClose:()=>e.go("program",{program:g.key}),title:"Program Created",width:"560px",footer:a(ee,null,a(G,{variant:"ghost",onClick:()=>e.
go("program",{program:g.key})},"Just Open It"),a(G,{variant:"primary",icon:"link",onClick:()=>e.useProgram({key:g.key,name:g.name,version:g.version})},"Use It f\
or This Opportunity"))},a(_e,{tone:"success",title:g.name+" "+g.version+" is ready"},"Use it for this opportunity, then choose its components and settings. When\
 it is ready, Review and Build starts the build from it.")):a(wt,{open:n,onClose:p?()=>{}:t,title:"New Program",width:"640px",footer:a(ee,null,a("span",{class:"\
muted-sm"},m?"Copies every component, setting and wording of the program you start from.":"Starts with only the always-on components switched on."),a("div",{class:"\
row-gap"},a(G,{variant:"ghost",onClick:t,disabled:!!p},"Cancel"),a(G,{variant:"primary",icon:"plus",busy:!!p,onClick:E,disabled:!e.isEditor},p?`Creating ${p.done}\
 of ${p.total}`:"Create Program")))},e.isEditor?null:a(_e,{tone:"info",title:"Only editors create programs"},"You can read every program and try choices in the \
builder. Ask a workspace editor for the editor role on this app to save one."),a("div",{class:"form-grid"},a("label",{class:"field"},a("span",{class:"field-labe\
l"},"Program name"),a(le,{value:c,onCommit:d,onInput:M=>d(M.currentTarget.value),placeholder:"e.g. Northern Uganda pilot","data-autofocus":!0})),a("label",{class:"\
field field-narrow"},a("span",{class:"field-label"},"Version"),a(le,{value:l,onCommit:u,onInput:M=>u(M.currentTarget.value)}))),a("div",{class:"field"},a("span",
{class:"field-label",id:"start-from"},"Start from"),a(Ln,{label:"Start from",options:z,value:m,onChange:f,columns:2})),b?a(_e,{tone:"error"},b):null)}function Na({
ctx:e}){let{lib:n,records:t}=e,[r,o]=B(!1),s=X(()=>{let f=n.byKey.programs,p={};return n.programs.forEach(v=>{let b=ao(v,f);(p[b]=p[b]||[]).push(v)}),Object.keys(
p).map(v=>{let b=p[v].slice().sort((h,g)=>String(g.version).localeCompare(String(h.version),void 0,{numeric:!0}));return{key:v,name:(f[v]||b[0]).name,programs:b}}).
sort((v,b)=>v.name.localeCompare(b.name))},[n]),i=n.blocks.filter(f=>!f.revision_of&&!f.program).length,c=n.openQuestions.filter(f=>f.status!=="settled").length,
d=[["Components",n.components.length,"in "+n.phases.length+" phases"],["Ways to run them",n.variants.length,"across the components"],["Settings",n.choices.length,
"a program can set"],["Building blocks",i,"forms, lessons, scripts"]],l=e.libraryOwner,u=l?l+"'s":"the library's",m=e.framed&&e.isEditor;return a("main",{class:"\
page"},a("section",{class:"hero"},a("div",{class:"hero-text"},a("div",{class:"eyebrow"},l?l+" graduation library":"Graduation program library"),a("h1",{class:"h\
ero-title"},m?"Choose this opportunity's program":"Design a graduation program from proven parts"),a("p",{class:"hero-lede"},m?"Use one of the programs below, o\
r make a new one from "+u+" modules. Then switch its components on, pick how each one runs, and start the build: ACE builds the apps.":"Choose the components a \
program includes, how each one runs and its settings, from "+u+" tested modules. The library writes the design documents ACE builds the apps from."),a(Be,{ctx:e}),
a("div",{class:"hero-actions"},a(G,{variant:"primary",size:"lg",icon:"plus",onClick:()=>o(!0)},"New Program"),a(G,{size:"lg",icon:"library",onClick:()=>e.go("li\
brary",{})},"Browse Library"))),m?null:a("dl",{class:"hero-stats"},d.map(([f,p,v])=>a("div",{class:"hero-stat"},a("dt",null,f),a("dd",null,p),a("span",null,v))))),
a("section",{class:"section"},a("div",{class:"section-head"},a("div",null,a("h2",{class:"section-title"},"Programs"),a("p",{class:"section-sub"},n.programs.length,
" programs in ",s.length," families. Each is a saved configuration of the library.")),c?a(G,{variant:"ghost",icon:"circle-help",onClick:()=>e.go("library",{tab:"\
questions"})},c," Open Questions"):null),s.map(f=>a("div",{class:"family",key:f.key},a("div",{class:"family-head"},a("h3",{class:"family-name"},f.name),a("span",
{class:"muted-sm"},f.programs.length," version",f.programs.length===1?"":"s")),a("div",{class:"program-grid"},f.programs.map((p,v)=>a(io,{ctx:e,program:p,latest:v===
0&&f.programs.length>1,key:p.key})))))),r?a(lo,{ctx:e,open:!0,onClose:()=>o(!1)}):null)}function co(e,n){let t=String(e).toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,60)||"section";if(n){let r=t,o=2;for(;n.has(r);)r=t+"-"+o++;
n.add(r),t=r}return t}function uo(e){let n=[],t="",r=e.trim().replace(/^\|/,"").replace(/\|$/,"");for(let o=0;o<r.length;o++){if(r[o]==="\\"&&r[o+1]==="|"){t+="\
|",o++;continue}if(r[o]==="|"){n.push(t.trim()),t="";continue}t+=r[o]}return n.push(t.trim()),n}function Bn(e){let n=String(e||"").replace(/\r\n/g,`
`).split(`
`),t=new Set,r=[],o=0,s=i=>/^\s*(?:[-*+] |\d+[.)] )/.test(i);for(;o<n.length;){let i=n[o];if(!i.trim()){o++;continue}let c=i.match(/^```(\w*)/);if(c){let u=[];for(o++;o<
n.length&&!/^```/.test(n[o]);)u.push(n[o++]);o++,r.push({type:"code",lang:c[1],text:u.join(`
`)});continue}let d=i.match(/^(#{1,6})\s+(.*)$/);if(d){let u=d[2].replace(/\s+#+\s*$/,"");r.push({type:"heading",level:d[1].length,text:u,id:co(u.replace(/[*_~`]/g,
""),t)}),o++;continue}if(/^(\*\s*\*\s*\*|-{3,}|_{3,})\s*$/.test(i)){r.push({type:"rule"}),o++;continue}if(/^\s*\|/.test(i)){let u=[];for(;o<n.length&&/^\s*\|/.test(
n[o]);)/^\s*\|(\s*:?-{2,}:?\s*\|)+\s*$/.test(n[o])||u.push(uo(n[o])),o++;r.push({type:"table",rows:u});continue}if(/^>/.test(i)){let u=[];for(;o<n.length&&/^>/.
test(n[o]);)u.push(n[o++].replace(/^>\s?/,""));r.push({type:"quote",children:Bn(u.join(`
`))});continue}if(s(i)){let u=/^\s*\d+[.)] /.test(i),m=[],f=i.match(/^\s*/)[0].length;for(;o<n.length&&(s(n[o])||/^\s{2,}\S/.test(n[o])&&m.length);){let p=n[o],
v=p.match(/^\s*/)[0].length;s(p)&&v<=f+1?m.push({text:p.replace(/^\s*(?:[-*+] |\d+[.)] )/,""),children:[]}):s(p)?m[m.length-1].children.push(p.replace(/^\s*(?:[-*+] |\d+[.)] )/,
"")):m[m.length-1].text+=" "+p.trim(),o++}r.push({type:"list",ordered:u,items:m});continue}let l=[i];for(o++;o<n.length&&n[o].trim()&&!/^(#{1,6}\s|```|\s*\||>)/.
test(n[o])&&!s(n[o]);)l.push(n[o++]);r.push({type:"para",text:l.join(`
`)})}return r}function Fa(e,n=3){return e.filter(t=>t.type==="heading"&&t.level<=n).map(t=>({id:t.id,level:t.level,text:t.text.replace(/[*_~`]/g,"")}))}var po=/(\[Removed: ~~[^~]+?~~\]|\*\*[^*]+?\*\*|~~[^~]+?~~|`[^`]+`|\[[^\]]+\]\([^)\s]+\)|\[[A-Z][A-Z0-9 —–-]{1,40}[A-Z]\]|\{\{[^}]+\}\}|(?<![\w*])\*[^*\s][^*]*?\*(?![\w*]))/g,
fo=/^(Changed|Added|Removed) (since\b|in\b)/,mo=["What it does.","Who and when.","Records.","Gates.","Payment and verification.","Settings.","Shared sections in\
cluded.","Form content.","Off-platform.","Learn.","Indicators.","Open questions.","Curriculum.","Setup (off-platform, before launch).","Settings it reads.","Pra\
ctice question.","Assessment bank.","Read aloud:","Steps:","Goal:","Key messages:","Delivery:","Feedback:","Review note:"],ho=/^(To decide|Not set)$/;function vo(e){
if(e.length<=4&&!/\s/.test(e))return e;let n=e.toLowerCase();return n.charAt(0).toUpperCase()+n.slice(1)}var go={FIXED:"fixed",ACE:"ace"};function yo(e,n){let t=e.
slice(1,-1),r=go[t]||(/NOT YET|CONFIRM|RECONSTRUCTED|TO DO|TODO/.test(t)?"warn":"neutral");return a("span",{key:n,class:"md-tag md-tag-"+r,title:t},vo(t))}function _o(e){
let n=String(e||"");for(let t of mo){if(n===t||n==="**"+t+"**")return[t,""];if(n.startsWith(t+" "))return[t,n.slice(t.length+1)];if(n.startsWith("**"+t+"** "))return[
t,n.slice(t.length+5)]}return null}function fe(e,n=0){let t=String(e??"").split(po),r=[];return t.forEach((o,s)=>{if(!o)return;let i=n+"-"+s;if(o.startsWith("[R\
emoved: ~~")&&o.endsWith("~~]"))r.push(a("span",{key:i,class:"md-removed"},a("span",{class:"md-change md-change-removed"},"Removed"),a("del",null,fe(o.slice(12,
-3),i))));else if(o.startsWith("**")&&o.endsWith("**")&&o.length>4){let c=o.slice(2,-2);if(fo.test(c)){let d=c.split(" ")[0].toLowerCase(),l=c.replace(/:$/,"").
match(/^(\S+) (.*?)(?: \[([^\]]+)\])?$/);r.push(a("span",{key:i,class:"md-change-mark"},a("span",{class:"md-change md-change-"+d},l[1]),a("span",{class:"md-chan\
ge-note"},l[2]+(l[3]?" · "+l[3]:""))))}else r.push(a("strong",{key:i},fe(c,i)))}else if(/^\[[A-Z][A-Z0-9 —–-]{1,40}[A-Z]\]$/.test(o))r.push(yo(o,i));else if(o.
startsWith("~~")&&o.endsWith("~~"))r.push(a("del",{key:i},fe(o.slice(2,-2),i)));else if(o.startsWith("`")&&o.endsWith("`"))r.push(a("code",{key:i},o.slice(1,-1)));else if(o.
startsWith("{{")&&o.endsWith("}}"))r.push(a("span",{key:i,class:"md-token",title:"Filled in per program"},o.slice(2,-2)));else if(o.startsWith("[")){let c=o.match(
/^\[([^\]]+)\]\(([^)\s]+)\)$/),d=c&&/^https:\/\//.test(c[2]);r.push(d?a("a",{key:i,href:c[2],target:"_blank",rel:"noopener noreferrer"},c[1]):c?c[1]:o)}else o.startsWith(
"*")&&o.endsWith("*")&&o.length>2?r.push(a("em",{key:i},fe(o.slice(1,-1),i))):o.split(`
`).forEach((d,l)=>{l&&r.push(a("br",{key:i+"br"+l})),d&&r.push(d)})}),r}var qa=e=>/\*\*(Changed|Added|Removed) (since|in)\b|\[Removed: ~~/.test(e);function bo(e,n){
return ho.test(e)?a("span",{class:"md-pill"},e):fe(e,n)}function wo(e,n){let t=_o(e),r=qa(e)?"md-changed":/^(\*\*)?ID:/.test(e)?"md-meta":void 0;return t?a("p",
{key:n,class:"md-lead"+(r?" "+r:"")},a("span",{class:"md-label"},t[0].replace(/[.:]$/,"")),t[1]?fe(t[1],n):null):a("p",{key:n,class:r},fe(e,n))}function Ha(e,n){
switch(e.type){case"heading":return a("h"+Math.min(e.level+1,6),{key:n,id:e.id,class:"md-h md-h"+e.level},fe(e.text,n));case"rule":return a("hr",{key:n});case"c\
ode":return a("pre",{key:n,class:"md-pre"},a("code",null,e.text));case"quote":return a("blockquote",{key:n},e.children.map(Ha));case"table":{let[t,...r]=e.rows;
return a("div",{key:n,class:"md-table-wrap"},a("table",{class:"md-table"},t?a("thead",null,a("tr",null,t.map((o,s)=>a("th",{key:s},fe(o,n+"-"+s))))):null,a("tbo\
dy",null,r.map((o,s)=>a("tr",{key:s},o.map((i,c)=>a("td",{key:c},bo(i,n+"-"+s+"-"+c))))))))}case"list":return a(e.ordered?"ol":"ul",{key:n,class:e.ordered?"md-s\
teps":void 0},e.items.map((t,r)=>a("li",{key:r,class:qa(t.text)?"md-changed":void 0},fe(t.text,n+"-"+r),t.children.length?a("ul",null,t.children.map((o,s)=>a("l\
i",{key:s},fe(o,n+"-"+r+"-"+s)))):null)));default:return wo(e.text,n)}}function Pe({blocks:e,text:n,class:t}){let r=e||Bn(n);return a("div",{class:"md "+(t||"")},
r.map(Ha))}var Te={find:"p-find",support:"p-support",track:"p-track",oversee:"p-oversee"},Ua=["NGN","USD","UGX","KES","ETB","GHS","TZS","RWF"];function Ct({ctx:e,program:n}){
if(!e.framed||!e.linked||e.linked===n.key)return null;let t=e.lib.byKey.programs[e.linked];return a("div",{class:"page-band"},a("div",{class:"band-note band-not\
e-action"},a(T,{name:"info",size:14}),a("span",null,"This opportunity builds ",t?t.name+" "+t.version:"another program",". You are looking at ",n.name," ",n.version,
"."),e.isEditor?a(G,{size:"sm",icon:"link",onClick:()=>e.useProgram(n)},"Use This Program Instead"):null))}var xt=null;function ko(e){return xt??!!(e&&e.params&&
e.params.details==="1")}function xo(e){xt=e}var $a={"community-entry":"Learn each community before household work.","household-id":"Find the households to asses\
s.",eligibility:"Score and rank household poverty.",validation:"Check the list with the community.",enrollment:"Enroll each eligible woman who agrees.",onboarding:"\
ID, phone and account before money.",consumption:"Regular cash so households can eat.",savings:"Groups that run their own savings.","business-groups":"Small gro\
ups run a business together.",livelihood:"Plan the livelihood the grant funds.",sessions:"Record each weekly group meeting.","asset-transfer":"Send the grant an\
d confirm it arrived.",coaching:"Home visits to coach each woman.",monitoring:"Follow how her livelihood is going.",outcomes:"Measure change with repeated surve\
ys.",graduation:"Decide graduation against the criteria.",supervision:"Supervisors observe and support coaches.",escalation:"Raise concerns and refer for help.",
learn:"Teach each role before it starts."};function So(e){if($a[e.key])return $a[e.key];let n=String(e.purpose||"").split(/\s+/).filter(Boolean);return n.length<=
8?n.join(" "):n.slice(0,8).join(" ").replace(/[,;:]$/,"")+"…"}var Et="Ready to build. Anything left on default is listed for you to confirm.",Rn="Generated fr\
om your choices. This is what ACE builds from.";function Nn({ctx:e,program:n,view:t,details:r,onDetails:o}){let s=Mn(n,e.lib.byKey.programs),i=e.saveState,c=null;
return e.isEditor?i.error?c=a("span",{class:"save-state error"},a(T,{name:"circle-alert",size:14}),"Not saved"):i.pending||i.saving?c=a("span",{class:"save-stat\
e"},a(T,{name:"loader-circle",size:14,class:"spin"}),"Saving"):i.savedAt&&(c=a("span",{class:"save-state ok"},a(T,{name:"circle-check",size:14}),"All changes sa\
ved")):c=a("span",{class:"save-state",title:"Only editors save changes"},a(T,{name:"eye",size:14}),"Exploring, not saved"),a("div",{class:"program-header"},a("d\
iv",{class:"program-header-inner"},a("div",{class:"program-header-left"},a("nav",{class:"crumbs","aria-label":"Breadcrumb"},a("a",{href:"#",onClick:d=>{d.preventDefault(),
e.go("programs",{})}},"Programs"),a(T,{name:"chevron-right",size:14}),a("span",{"aria-current":"page"},n.name," ",n.version)),a("div",{class:"program-title-row"},
a("h1",{class:"program-title"},n.name),a("span",{class:"version version-lg"},n.version),a(ne,{tone:n.status==="published"?"success":"info"},n.status==="publishe\
d"?"Published":"Draft"),s.kind!=="baseline"?a("span",{class:"muted-sm hide-narrow"},s.label):null),a(Be,{ctx:e})),a("div",{class:"program-header-right"},c,o?a("\
label",{class:"details-toggle",title:"Show every setting, open question and note on each component"},a(zn,{checked:!!r,label:"Show details",onChange:o}),a("span",
null,"Show Details")):null,a(nn,{label:"View",value:t,onChange:d=>e.setParams(Object.assign({},e.params,{view:d==="build"?"":d,doc:d==="preview"?e.params.doc||"\
summary":"",build:""})),options:[{value:"build",label:"Design",icon:"sliders-horizontal"},{value:"preview",label:a(ee,null,"Documents",a("span",{class:"seg-extr\
a"}," (generated)")),icon:"file-text",title:Rn}]}))))}function Co({ctx:e,choice:n,entry:t,onValue:r,disabled:o}){let s=t?t.value:null,i="c-"+n.key.replace(/[^a-zA-Z0-9]/g,
"-"),c=(n.options||[]).map(l=>({value:l.value,label:l.label})),d=t&&t.text&&s==null?String(t.text):"Default";switch(n.kind){case"yes_no":return a(nn,{label:n.label,
value:s===!0?!0:s===!1?!1:null,disabled:o,size:"sm",options:c.length?c:[{value:!0,label:"Yes"},{value:!1,label:"No"}],onChange:r});case"single_select":return c.
length<=3&&c.every(l=>String(l.label).length<=18)?a(nn,{label:n.label,value:s,options:c,onChange:r,disabled:o,size:"sm"}):a(Dn,{id:i,value:s,options:c,placeholder:d,
onChange:l=>r(l===""?null:l),disabled:o,ariaLabel:n.label});case"multi_select":return a(La,{label:n.label,options:c,values:Array.isArray(s)?s:[],onChange:r,disabled:o});case"\
number":{let l=u=>u===""||u==null?null:Number(u);if(n.range){let u=s&&typeof s=="object"?s:{};return a("div",{class:"range-inputs"},a(le,{type:"number",ariaLabel:n.
label+" from",value:u.min,min:n.min,max:n.max,placeholder:"Default",disabled:o,suffix:n.unit,onCommit:m=>r(l(m)==null&&u.max==null?null:{min:l(m),max:u.max==null?
null:u.max})}),a("span",{class:"range-sep"},"to"),a(le,{type:"number",ariaLabel:n.label+" to",value:u.max,min:n.min,max:n.max,placeholder:"Default",disabled:o,suffix:n.
unit,onCommit:m=>r(l(m)==null&&u.min==null?null:{min:u.min==null?null:u.min,max:l(m)})}))}return a(le,{id:i,type:"number",value:typeof s=="number"?s:"",min:n.min,
max:n.max,suffix:n.unit,placeholder:d,disabled:o,ariaLabel:n.label,onCommit:u=>r(l(u)),class:"input-num"})}case"money":{let l=s&&typeof s=="object"?s:{},u=l.currency||
n.currency||"NGN";return a("div",{class:"money-inputs"},a("div",{class:"select select-sm"},a("select",{"aria-label":n.label+" currency",value:u,disabled:o,onChange:m=>r(
l.amount==null?null:{amount:l.amount,currency:m.currentTarget.value})},Ua.concat(Ua.indexOf(u)<0?[u]:[]).map(m=>a("option",{value:m},m))),a(T,{name:"chevron-dow\
n",size:14,class:"select-caret"})),a(le,{id:i,type:"number",value:l.amount,placeholder:"Default",disabled:o,ariaLabel:n.label+" amount",onCommit:m=>r(m===""?null:
{amount:Number(m),currency:u})}))}default:return a(le,{id:i,value:typeof s=="string"?s:t&&t.text||"",multiline:String(t&&t.text||"").length>60,placeholder:"Defa\
ult",disabled:o,ariaLabel:n.label,onCommit:l=>r(l.trim()?l:null)})}}function Ga({ctx:e,program:n,choice:t,variant:r,entry:o,onValue:s,details:i}){let c=aa(e.G,t,
o,n),d=o&&o.value==null&&o.text,l=ut(c),u=!!(o&&c&&t.kind!=="text"&&!d),m=u&&sa(c,e.G.pgFormatValue(t,o.value));return a("div",{class:"choice"+(o?" set":""),title:u?
"Prints as: "+c:void 0},a("div",{class:"choice-head"},a("label",{class:"choice-label",for:"c-"+t.key.replace(/[^a-zA-Z0-9]/g,"-")},t.label),a(de,{info:Ta(t,r)}),
l?a(ne,{tone:"neutral"},"Placeholder"):null,o?null:a("span",{class:"choice-default",title:"Left on default: ACE fills it in and lists it for you to confirm"},"D\
efault"),t.only_if_set?a(ne,{tone:"neutral",title:"Printed in the design doc only when this program sets it"},"Optional"):null),a(Co,{ctx:e,choice:t,entry:o,onValue:s}),
d&&i?a("div",{class:"choice-note"},a(T,{name:"info",size:13}),'The source words it as "',o.text,'". Pick a value to replace those words.'):null,u&&i?a("div",{class:"\
choice-prints"+(m?" show":"")},'Prints as: "',c,'"'):null,i&&t.kind==="text"&&t.typing_note?a("div",{class:"choice-help"},t.typing_note):null,i&&(t.kind==="numb\
er"||t.kind==="money")&&t.allowed_values&&!/^an? (range|number|amount)\.?$/i.test(t.allowed_values.trim())?a("div",{class:"choice-help"},"Allowed: ",t.allowed_values):
null)}function Ya(e){return String(e||"").replace(/\[Removed: ~~[^~]*~~\]|~~[^~]*~~/g,"").replace(/\*\*[^*]+\*\*\s*/g,"").replace(/\s{2,}/g," ").trim()}var Wa="\
Where Smallholder Seasonal and Kaduna-adjacent word a thing differently (scripts, some form wording, section 5), the library uses the wording that matches the f\
ocus.";function Eo({ctx:e,program:n,details:t}){let{lib:r,G:o,records:s}=e,i=n.components["community-entry"]||{program:n.key,component:"community-entry",enabled:!0,
variant:"community-entry.walk",values:{}},c=r.byKey.choices[An],d=i.values&&i.values[An]?i.values[An].value:null,l=xa(o,s,n.key),u=vt(s),m=u.find(_=>_.focus===l),
f=["sessions","coaching"].some(_=>n.components[_]&&n.components[_].enabled),p=n.curriculum||"",v=_=>{let z=c&&(c.options||[]).find(E=>E.value===_);return z?z.label:
"Farming"},b=_=>e.updateProgramComponent(Object.assign({},i,{program:n.key,component:"community-entry",values:xn(o,i.values,c,_)})),h=u.map(_=>({value:_.value,label:_.
label})).concat([{value:"none",label:"No coaching curriculum"}]),g="The session guides group sessions and home visits follow. Default: the one that matches the \
focus."+(f?"":" Needs Group sessions or Individual coaching."),k=_=>t?a("div",{class:"choice-help"},_):null;return a("section",{class:"phase",id:"phase-settings",
"aria-labelledby":"phase-title-settings"},a("header",{class:"phase-head"},a("span",{class:"phase-num phase-num-lg p-settings"},a(T,{name:"sliders-horizontal",size:16})),
a("div",null,a("h2",{class:"phase-title",id:"phase-title-settings"},"Program Settings"),t?a("p",{class:"phase-desc"},"What the program calls its roles and group\
s, its focus, and the coaching curriculum. The documents use them throughout."):null)),a("article",{class:"comp-card on settings-card"},a("div",{class:"settings\
-row"+(t?" settings-row-details":"")},a("div",{class:"mini-field",title:"The name every form, lesson and message uses for the coach role, for example Coach or M\
entor."},a("div",{class:"mini-label-row"},a("label",{class:"mini-label",for:"ps-coach"},"Coach Role"),a(de,{info:en.coach})),a(le,{id:"ps-coach",value:n.coach_display_name||
"",placeholder:"Coach",ariaLabel:"Coach role shown as",onCommit:_=>e.updateProgram(n.key,{coach_display_name:_.trim()||"Coach"})}),k("The name every form, lesso\
n and message uses for the coach role, for example Coach or Mentor.")),a("div",{class:"mini-field",title:"What the app calls a savings group, for example farmer\
 group or Business Savings Group."},a("div",{class:"mini-label-row"},a("label",{class:"mini-label",for:"ps-group"},"Group Name"),a(de,{info:en.group})),a(le,{id:"\
ps-group",value:n.group_display_name||"",placeholder:"Default",ariaLabel:"Savings group shown as",onCommit:_=>e.updateProgram(n.key,{group_display_name:_.trim()})}),
k("What the app calls a savings group, for example farmer group or Business Savings Group.")),a("div",{class:"mini-field",title:Wa},a("div",{class:"mini-label-r\
ow"},a("label",{class:"mini-label",for:"ps-focus"},"Focus"),a(de,{info:en.focus})),c?a(Dn,{id:"ps-focus",ariaLabel:"Focus",value:d,placeholder:"Default: "+v(l),
options:(c.options||[]).map(_=>({value:_.value,label:_.label})),onChange:_=>b(_||null)}):null,k(Wa+" The same setting as the walk's Focus.")),a("div",{class:"mi\
ni-field",title:g},a("div",{class:"mini-label-row"},a("label",{class:"mini-label",for:"ps-curriculum"},"Curriculum"),a(de,{info:en.curriculum})),a(Dn,{id:"ps-cu\
rriculum",ariaLabel:"Coaching curriculum",value:p,placeholder:"Default"+(m?": "+m.label:""),options:h,onChange:_=>e.updateProgram(n.key,Ca(s,_))}),k(g)))))}function Va({
ctx:e,program:n,variantKey:t}){let{G:r,records:o}=e,s=Oa(r,o,n.key,t);if(!s.length)return null;let i=Ea(o,n.key,"criteria"),c=u=>e.replaceProgramRows(n.key,"cri\
teria",Aa(n.key,u)),d=(u,m)=>c(s.map((f,p)=>p===u?Object.assign({},f,m):f)),l=s.filter(u=>u.included).length;return a("div",{class:"comp-section"},a("div",{class:"\
comp-section-label"},"Graduation Criteria ",a("span",{class:"muted-sm"},l," of ",s.length," apply",i?"":", the library's list for this option")),a("ul",{class:"\
criteria-list"},s.map((u,m)=>a("li",{class:"criterion"+(u.included?"":" off"),key:u.key},a("label",{class:"criterion-check"},a("input",{type:"checkbox",checked:u.
included,onChange:f=>d(m,{included:f.currentTarget.checked})}),a("span",{class:"criterion-text"},Ya(u.label).replace(/\s*\(required\)|\s*\(only alone\)/gi,""))),
u.included?a("div",{class:"criterion-dials"},a(nn,{label:"Criterion "+(m+1)+": required",size:"sm",value:!!u.requiredNow,options:[{value:!0,label:"Required"},{value:!1,
label:"Counts toward the rule"}],onChange:f=>d(m,{requiredNow:f})}),u.thresholds.map((f,p)=>a(le,{key:f,ariaLabel:"Threshold: "+f.replace(/[{}]/g,""),value:u.values[p]||
"",placeholder:f.replace(/^\{criterion /,"Threshold: ").replace(/\}$/,"")+" (set after baseline)",onCommit:v=>{let b=u.values.slice();b[p]=v,d(m,{values:b})},class:"\
criterion-threshold"}))):null))),a("div",{class:"choice-help"},"How many must be met is the Rule setting above. A threshold left empty stays a placeholder for A\
CE to flag."))}function Mo({ctx:e,program:n,details:t}){let{G:r,records:o}=e,[s,i]=B(!1),c=Ke(r,o,n.key,"specifics");if(!c.length)return null;let d=c.filter(u=>!yt(
u)),l=a("div",{class:"settings-grid"},c.map(u=>{let m=yt(u),f=Ya(u.value);return a("div",{class:"choice set"+(m?" choice-generated":""),key:u.item},a("div",{class:"\
choice-head"},a("span",{class:"choice-label"},u.item),!m&&ut(f)?a(ne,{tone:"neutral"},"Placeholder"):null),m?a("div",{class:"choice-help"},"From Program Setting\
s."):a(le,{ariaLabel:u.item,value:f,multiline:f.length>60,onCommit:p=>e.replaceProgramRows(n.key,"specifics",Pa(r,o,n.key,u.item,p.trim()))}))}));return a("sect\
ion",{class:"phase",id:"phase-specifics","aria-labelledby":"phase-title-specifics"},a("header",{class:"phase-head"},a("span",{class:"phase-num phase-num-lg p-se\
ttings"},a(T,{name:"file-text",size:16})),a("div",null,a("h2",{class:"phase-title",id:"phase-title-specifics"},"Program Specifics"),t?a("p",{class:"phase-desc"},
"What the design doc lists as this program's specifics and placeholders. Set what you know; anything left as a placeholder is flagged for ACE, never filled in."):
null)),t?a("article",{class:"comp-card on settings-card"},l):a("article",{class:"comp-card on comp-row comp-row-solo"},a(Qa,{open:s,onToggle:()=>i(!s),label:"Ad\
just specifics (optional)",count:W(d.length,"item")+" · defaults are fine",id:"adj-specifics"},l)))}function Qa({open:e,onToggle:n,label:t,count:r,id:o,children:s}){
return a("div",{class:"adjust"+(e?" open":"")},a("button",{type:"button",class:"adjust-btn","aria-expanded":e?"true":"false","aria-controls":o,onClick:n},a(T,{name:e?
"chevron-down":"chevron-right",size:14}),a("span",{class:"adjust-label"},t),r?a("span",{class:"adjust-count"},r):null),e?a("div",{class:"adjust-body",id:o},s):null)}
var St="Rebuilt from Sophie Feintuch's emails; confirm the wording with her.";function Oo({ctx:e,program:n,component:t,questions:r,toConfirm:o,changes:s,baseVersion:i,
section:c,onClose:d}){return ie(()=>{if(!c)return;let l=document.getElementById("cd-"+c);l&&l.scrollIntoView({block:"start"})},[c]),a(tn,{open:!0,onClose:d,width:"\
min(640px, 94vw)",title:t?t.name:"Across the program",subtitle:a(ee,null,a(T,{name:t?t.icon:"circle-help",size:14}),n.name," ",n.version)},r.length?a("section",
{class:"detail-section",id:"cd-questions"},a("div",{class:"detail-label"},W(r.length,"open question")),a("ul",{class:"plain-list"},r.map(l=>a("li",{class:"plain\
-item",key:l.key},a("div",{class:"plain-title"},l.title.replace(/[:\s]+$/,"")),a(Pe,{text:l.body}),a("div",{class:"ref"},"Reference ",l.key))))):null,o.length?a(
"section",{class:"detail-section",id:"cd-confirm"},a("div",{class:"detail-label"},"Wording to confirm"),a("p",{class:"muted-sm"},St),a("ul",{class:"plain-list"},
o.map(l=>a("li",{class:"plain-item",key:l.key},a("div",{class:"plain-title"},l.title),l.summary?a("p",{class:"muted"},l.summary):null,a("div",{class:"ref"},"Ref\
erence ",l.key))))):null,s.length?a("section",{class:"detail-section",id:"cd-changes"},a("div",{class:"detail-label"},W(s.length,"change")," since ",i),a("ul",{
class:"change-list"},s.map(l=>a("li",{class:"change",key:l.delta_id},a("div",{class:"change-head"},a("span",{class:"md-change md-change-"+(l.change==="add"?"add\
ed":l.change==="remove"?"removed":"changed")},l.change==="add"?"Added":l.change==="remove"?"Removed":"Changed"),l.result==="reconstructed"?a(ne,{tone:"neutral",
title:St},"To confirm"):null,l.result==="skipped"?a(ne,{tone:"error"},"Not applied"):null),a("div",{class:"change-target"},l.target),l.after?a("p",{class:"chang\
e-after"},l.after):null,l.result==="skipped"&&l.reason?a("p",{class:"change-reason"},"Why not: ",l.reason):null,a("div",{class:"change-source"},a(T,{name:"histo\
ry",size:12}),l.source),a("div",{class:"ref"},"Reference ",l.delta_id))))):null)}function Ao({ctx:e,component:n,pc:t,onPick:r}){let{lib:o}=e,s=o.byKey.variants[t.
variant];if(!s)return null;let i=Pn(s),c=n.variants.filter(u=>u!==t.variant).map(u=>o.byKey.variants[u]).filter(Boolean),d=Object.assign({},i,{title:"How it run\
s: "+s.name,lines:i.lines.concat(c.length?["Other ways: "+Je(c.map(u=>u.name))+". Show Details compares them."]:[])}),l=a(de,{info:d,label:n.name+": how it runs"});
return n.variants.length<2?a("span",{class:"variant-wrap"},a("span",{class:"variant-chip static",title:"How it runs: "+s.name+(s.when_to_choose?". "+s.when_to_choose:
"")},s.name),l):a("span",{class:"variant-wrap"},a("span",{class:"variant-chip",title:"How it runs"+(s.when_to_choose?": "+s.when_to_choose:"")},a("select",{"ari\
a-label":n.name+": how it runs",value:t.variant,onChange:u=>r(u.currentTarget.value)},n.variants.map(u=>a("option",{value:u},o.byKey.variants[u].name))),a(T,{name:"\
chevron-down",size:13,class:"variant-caret"})),l)}function Za(e,n){return e?n?n>=e?W(e,"setting")+" · all chosen":W(e,"setting")+" · "+n+" chosen, the rest de\
fault":W(e,"setting")+" · defaults":""}function Po({ctx:e,program:n,component:t,changes:r,questions:o,reconstructed:s,baseVersion:i,onDetails:c,details:d}){let{
lib:l,G:u}=e,m=n.components[t.key]||{program:n.key,component:t.key,enabled:!!t.required,variant:t.variants[0]||"",values:{}},f=!!(m.enabled&&m.variant),p=l.byKey.
variants[m.variant],[v,b]=B(!1),h=p?p.choices.map(w=>l.byKey.choices[w]):[],g=h.filter(w=>m.values[w.key]).length,k=!!t.required,_=w=>e.updateProgramComponent(Object.
assign({},w,{program:n.key,component:t.key})),[z,E]=B(!1),M=[];if(o.length&&M.push(a("button",{type:"button",class:"flag flag-q",onClick:()=>c("questions")},a(T,
{name:"circle-help",size:12}),W(o.length,"open question"))),s.length&&M.push(a("button",{type:"button",class:"flag",title:St,onClick:()=>c("confirm")},a(T,{name:"\
clock",size:12}),"To confirm")),r.length&&M.push(a("button",{type:"button",class:"flag flag-c",onClick:()=>c("changes")},a(T,{name:"git-compare",size:12}),W(r.length,
"change")," since ",i)),!d){let w=t.key==="graduation"&&m.variant,C=f&&(h.length||w||M.length),P=t.purpose+(k&&t.required_basis?" Always on: "+t.required_basis:
"");return a("article",{class:"comp-card comp-row"+(f?" on":" off"),id:"comp-"+t.key},a("div",{class:"row-main"},a("span",{class:"comp-icon comp-icon-sm "+Te[t.
phase]},a(T,{name:t.icon,size:16})),a("div",{class:"row-titles",title:P},a("h3",{class:"row-name"},t.name,k?a(T,{name:"lock",size:12,class:"row-lock",label:"Alw\
ays on"}):null,a(de,{info:_t(t)})),a("p",{class:"row-purpose"},So(t))),f?a(Ao,{ctx:e,component:t,pc:m,onPick:x=>_(dt(m,x))}):a("span",{class:"row-off"},"Off"),a(
zn,{checked:f,locked:k,disabled:k,label:(f?"Switch off ":"Switch on ")+t.name,onChange:x=>_(pt(m,x,t))})),C?a(Qa,{open:z,onToggle:()=>E(!z),id:"adj-"+t.key,label:h.
length||w?"Adjust settings (optional)":"Notes (optional)",count:h.length?Za(h.length,g):w?"criteria · defaults":""},w?a(Va,{ctx:e,program:n,variantKey:m.variant}):
null,h.length?a("div",{class:"choice-grid"},h.map(x=>a(Ga,{key:x.key,ctx:e,program:n,choice:x,variant:p,entry:m.values[x.key],onValue:L=>_(Object.assign({},m,{values:xn(
u,m.values,x,L)}))}))):null,M.length?a("div",{class:"comp-flags"},M):null):null)}return a("article",{class:"comp-card"+(f?" on":" off"),id:"comp-"+t.key},a("hea\
der",{class:"comp-head"},a("span",{class:"comp-icon "+Te[t.phase]},a(T,{name:t.icon,size:20})),a("div",{class:"comp-titles"},a("div",{class:"comp-name-row"},a("\
h3",{class:"comp-name"},t.name),a(de,{info:_t(t)}),k?a(ne,{tone:"neutral",icon:"lock"},"Always on"):null),a("p",{class:"comp-purpose"},t.purpose),v?a("p",{class:"\
comp-why"},t.required_basis):null),a("div",{class:"comp-switch"},a(zn,{checked:f,locked:k,disabled:k,label:(f?"Switch off ":"Switch on ")+t.name,onChange:w=>_(pt(
m,w,t))}),a("span",{class:"comp-switch-label"},k?"Required":f?"On":"Off"))),f?a("div",{class:"comp-body"},t.variants.length>1?a("div",{class:"comp-section"},a("\
div",{class:"comp-section-label"},"How it runs"),a(Ln,{label:t.name+": how it runs",value:m.variant,columns:t.variants.length>2?2:t.variants.length,onChange:w=>_(
dt(m,w)),options:t.variants.map(w=>{let C=l.byKey.variants[w],P=C.adds||{},x=[];return(P.forms||[]).length&&x.push(W(P.forms.length,"form")),(P.lessons||[]).length&&
x.push(W(P.lessons.length,"lesson")),(P.roles||[]).length&&x.push(P.roles.join(", ")),{value:w,label:C.name,description:C.when_to_choose,meta:x.join(" · "),info:a(
de,{info:Pn(C),label:C.name+" (how it runs)"}),badge:/named only/.test(C.status)?a(ne,{tone:"neutral",title:"No design document specifies it yet"},"Not yet spec\
ified"):null}})})):p?a("div",{class:"comp-variant-single"},a("span",{class:"comp-section-label"},"How it runs"),a("span",{class:"comp-variant-name"},p.name),a(de,
{info:Pn(p),label:p.name+" (how it runs)"})):null,t.key==="graduation"&&m.variant?a(Va,{ctx:e,program:n,variantKey:m.variant}):null,h.length?a("div",{class:"com\
p-section"},a("div",{class:"comp-section-label"},"Settings ",a("span",{class:"muted-sm"},Za(h.length,g))),a("div",{class:"choice-grid"},h.map(w=>a(Ga,{key:w.key,
ctx:e,program:n,choice:w,variant:p,entry:m.values[w.key],details:!0,onValue:C=>_(Object.assign({},m,{values:xn(u,m.values,w,C)}))})))):null):a("div",{class:"com\
p-off-note"},p?a(ee,null,"Not in this program. Switching it on brings back ",a("strong",null,p.name),Object.keys(m.values||{}).length?" with its settings":"","."):
"Not in this program."),M.length||t.required_basis?a("footer",{class:"comp-foot"},a("div",{class:"comp-flags"},M),t.required_basis?a("button",{type:"button",class:"\
link-btn","aria-expanded":v?"true":"false",onClick:()=>b(!v)},k?"Why is it always on?":"Can it be switched off?"):null):null)}function To({ctx:e,program:n,stats:t,
generalQuestions:r,onGeneral:o,details:s}){let[i,c]=B(!1),d=[{icon:"file-text",label:"Design doc",sub:"Every setting, with the changes marked"},{icon:"package",
label:"Deliver app",sub:W(t.forms.length,"form")+" for "+W(t.roles.length,"role")},{icon:"graduation-cap",label:"Learn app",sub:W(t.lessons.length,"lesson")}],l=[
["Components",t.componentsOn+"/"+t.componentsTotal,"layers"],["Forms",t.forms.length,"clipboard-list"],["Learn lessons",t.lessons.length,"book-open"],["Roles",t.
roles.length,"users"]].concat(s?[["Payment units",t.payments,"wallet"],["On default",t.unsetChoices,"circle-dot"]]:[]),u=t.roles.map(m=>m.charAt(0).toUpperCase()+
m.slice(1));return a("aside",{class:"rail","aria-label":"Your Program"},a("div",{class:"rail-card"},a("div",{class:"rail-scroll"},a("div",{class:"rail-head"},a(
"div",{class:"rail-eyebrow"},"Your Program"),a("div",{class:"rail-title"},n.name," ",a("span",{class:"version"},n.version))),a("dl",{class:"rail-stats"},l.map(([
m,f,p])=>a("div",{class:"rail-stat",title:m==="Roles"?u.join(", "):void 0},a("dt",null,a(T,{name:p,size:13}),m),a("dd",null,f)))),a("p",{class:"rail-calm"},a(T,
{name:"circle-check",size:15}),a("span",null,Et)),s&&u.length?a("p",{class:"rail-roles"},a("span",{class:"rail-roles-k"},"Roles"),u.join(", ")):null,s?a("div",{
class:"rail-section"},a("div",{class:"rail-section-title"},"The build will produce"),a("ul",{class:"produce"},d.map(m=>a("li",null,a("span",{class:"produce-icon"},
a(T,{name:m.icon,size:15})),a("span",{class:"produce-text"},a("span",{class:"produce-label"},m.label),a("span",{class:"produce-sub"},m.sub))))),a("button",{type:"\
button",class:"link-btn","aria-expanded":i?"true":"false",onClick:()=>c(!i)},i?"Hide the forms":"Show the "+W(t.forms.length,"form")),i?a("ul",{class:"rail-form\
s"},t.forms.map(m=>a("li",null,m))):null):null,s&&r.length?a("button",{type:"button",class:"flag flag-q rail-flag",onClick:o},a(T,{name:"circle-help",size:12}),
W(r.length,"open question")," about the whole program"):null),a("div",{class:"rail-actions"},a(G,{variant:"primary",size:"lg",icon:"file-text",class:"w-full",onClick:()=>e.
setParams({program:n.key,view:"preview",doc:"summary",build:"1"})},"Review and Build"),a("p",{class:"rail-hint"},"Opens the generated documents (also under Docu\
ments, top right). ",Rn))))}function zo({lib:e,program:n,details:t}){let[r,o]=B(e.phases[0]&&e.phases[0].key);ie(()=>{let i=e.phases.map(d=>document.getElementById(
"phase-"+d.key)).filter(Boolean);if(!("IntersectionObserver"in window)||!i.length)return;let c=new IntersectionObserver(d=>{let l=d.filter(u=>u.isIntersecting).
sort((u,m)=>u.boundingClientRect.top-m.boundingClientRect.top);l[0]&&o(l[0].target.id.replace("phase-",""))},{rootMargin:"-80px 0px -60% 0px"});return i.forEach(
d=>c.observe(d)),()=>c.disconnect()},[e]);let s=i=>{let c=document.getElementById(i);c&&c.scrollIntoView({behavior:"smooth",block:"start"})};return a("nav",{class:"\
phase-nav","aria-label":"Phases"},a("div",{class:"phase-nav-title"},"Phases"),a("ol",null,e.phases.map((i,c)=>{let d=i.components.map(u=>e.byKey.components[u]),
l=d.filter(u=>n.components[u.key]&&n.components[u.key].enabled&&n.components[u.key].variant).length;return a("li",{class:r===i.key?"on":""},a("a",{href:"#phase-"+
i.key,onClick:u=>{u.preventDefault(),s("phase-"+i.key)}},a("span",{class:"phase-num "+Te[i.key]},c+1),a("span",{class:"phase-nav-name"},i.name),a("span",{class:"\
phase-nav-count"},l,"/",d.length)),t&&r===i.key?a("ul",{class:"phase-nav-comps"},d.map(u=>{let m=n.components[u.key],f=m&&m.enabled&&m.variant;return a("li",null,
a("a",{href:"#comp-"+u.key,class:f?"":"off",onClick:p=>{p.preventDefault(),s("comp-"+u.key)}},a("span",{class:"dot"+(f?" on":"")}),u.name))})):null)})))}function Mt(e){
let{lib:n,params:t}=e;return t.program&&n.byKey.programs[t.program]?n.byKey.programs[t.program]:n.programs.find(r=>r.status!=="published")||n.programs[0]}function Ja({
ctx:e}){let{lib:n,records:t}=e,r=Mt(e),o=r?r.key:"",[s,i]=B(null),[c,d]=B(()=>ko(e)),l=g=>{xo(g),d(g)},u=X(()=>o?Cn(e.G,n,t,o):null,[n,t,o]),m=X(()=>ia(n,t,o),[
n,t,o]),f=X(()=>En(n,o),[n,o]),p=X(()=>la(n,o),[n,o]);if(!r)return a("main",{class:"page"},a(jn,{icon:"layers",title:"No programs yet"},"Create one from the Pro\
grams page."));let v=r.based_on?n.byKey.programs[r.based_on]:null,b=v?v.version:"",h=s?s.component?{component:n.byKey.components[s.component],questions:f.byComponent[s.
component]||[],toConfirm:p[s.component]||[],changes:m.byComponent[s.component]||[]}:{component:null,questions:f.general,toConfirm:[],changes:[]}:null;return a("\
div",{class:"builder"},a(Nn,{ctx:e,program:r,view:"build",details:c,onDetails:l}),a(Ct,{ctx:e,program:r}),e.isEditor?null:a("div",{class:"page-band"},a("div",{class:"\
band-note"},a(T,{name:"eye",size:14}),"You are exploring: switch components and try settings; only editors save them.")),a("div",{class:"builder-grid"+(c?"":" b\
uilder-simple")},a(zo,{lib:n,program:r,details:c}),a("div",{class:"builder-main"},a(Eo,{ctx:e,program:r,details:c}),n.phases.map((g,k)=>a("section",{class:"phas\
e",id:"phase-"+g.key,"aria-labelledby":"phase-title-"+g.key},a("header",{class:"phase-head"},a("span",{class:"phase-num phase-num-lg "+Te[g.key]},k+1),a("div",{
title:c?void 0:g.description},a("h2",{class:"phase-title",id:"phase-title-"+g.key},g.name),c?a("p",{class:"phase-desc"},g.description):null)),a("div",{class:"co\
mp-list"},g.components.map(_=>{let z=n.byKey.components[_];return a(Po,{key:_,ctx:e,program:r,component:z,baseVersion:b,changes:m.byComponent[_]||[],questions:f.
byComponent[_]||[],reconstructed:p[_]||[],onDetails:E=>i({component:_,section:E}),details:c})})))),a(Mo,{ctx:e,program:r,details:c})),a(To,{ctx:e,program:r,stats:u,
details:c,generalQuestions:f.general,onGeneral:()=>i({component:null,section:"questions"})})),h?a(Oo,{ctx:e,program:r,component:h.component,questions:h.questions,
toConfirm:h.toConfirm,changes:h.changes,baseVersion:b,section:s.section,onClose:()=>i(null)}):null)}var re=Uint8Array,ce=Uint16Array,Lt=Int32Array,Dt=new re([0,0,0,0,0,0,0,0,1,1,1,1,2,2,2,2,3,3,3,3,4,4,4,4,5,5,5,5,0,0,0,0]),It=new re([0,0,0,0,1,1,2,2,3,3,4,4,5,
5,6,6,7,7,8,8,9,9,10,10,11,11,12,12,13,13,0,0]),Xa=new re([16,17,18,0,8,7,9,6,10,5,11,4,12,3,13,2,14,1,15]),as=function(e,n){for(var t=new ce(31),r=0;r<31;++r)t[r]=
n+=1<<e[r-1];for(var o=new Lt(t[30]),r=1;r<30;++r)for(var s=t[r];s<t[r+1];++s)o[s]=s-t[r]<<5|r;return{b:t,r:o}},ss=as(Dt,2),Lo=ss.b,At=ss.r;Lo[28]=258,At[258]=28;
var os=as(It,0),zi=os.b,Ka=os.r,Pt=new ce(32768);for(q=0;q<32768;++q)be=(q&43690)>>1|(q&21845)<<1,be=(be&52428)>>2|(be&13107)<<2,be=(be&61680)>>4|(be&3855)<<4,Pt[q]=
((be&65280)>>8|(be&255)<<8)>>1;var be,q,sn=(function(e,n,t){for(var r=e.length,o=0,s=new ce(n);o<r;++o)e[o]&&++s[e[o]-1];var i=new ce(n);for(o=1;o<n;++o)i[o]=i[o-
1]+s[o-1]<<1;var c;if(t){c=new ce(1<<n);var d=15-n;for(o=0;o<r;++o)if(e[o])for(var l=o<<4|e[o],u=n-e[o],m=i[e[o]-1]++<<u,f=m|(1<<u)-1;m<=f;++m)c[Pt[m]>>d]=l}else
for(c=new ce(r),o=0;o<r;++o)e[o]&&(c[o]=Pt[i[e[o]-1]++]>>15-e[o]);return c}),ze=new re(288);for(q=0;q<144;++q)ze[q]=8;var q;for(q=144;q<256;++q)ze[q]=9;var q;for(q=
256;q<280;++q)ze[q]=7;var q;for(q=280;q<288;++q)ze[q]=8;var q,Fn=new re(32);for(q=0;q<32;++q)Fn[q]=5;var q,Do=sn(ze,9,0);var Io=sn(Fn,5,0);var is=function(e){return(e+7)/8|0},ls=function(e,n,t){return(n==null||n<0)&&(n=0),(t==null||t>e.length)&&(t=e.length),new re(e.subarray(n,t))};var jo=["unexpected EOF","invalid block type","invalid length/literal","invalid distance","stream finished","no stream handler",,"no callback","invalid UTF-8 da\
ta","invalid extra field","date not in range 1980-2099","filename too long","stream finishing","invalid zip data","comment too long"],Re=function(e,n,t){var r=new Error(
n||jo[e]);if(r.code=e,Error.captureStackTrace&&Error.captureStackTrace(r,Re),!t)throw r;return r};var we=function(e,n,t){t<<=n&7;var r=n/8|0;e[r]|=t,e[r+1]|=t>>8},rn=function(e,n,t){t<<=n&7;var r=n/8|0;e[r]|=t,e[r+1]|=t>>8,e[r+2]|=t>>16},Ot=function(e,n){for(var t=[],
r=0;r<e.length;++r)e[r]&&t.push({s:r,f:e[r]});var o=t.length,s=t.slice();if(o<=1){var i=o&&t[0].s,c=new re(i+1);return c[i]=1,{t:c,l:1}}t.sort(function(M,w){return M.
f-w.f}),t.push({s:-1,f:25001});var d=t[0],l=t[1],u=0,m=1,f=2;for(t[0]={s:-1,f:d.f+l.f,l:d,r:l};m!=o-1;)d=t[t[u].f<t[f].f?u++:f++],l=t[u!=m&&t[u].f<t[f].f?u++:f++],
t[m++]={s:-1,f:d.f+l.f,l:d,r:l};for(var p=s[0].s,r=1;r<o;++r)s[r].s>p&&(p=s[r].s);var v=new ce(p+1),b=Tt(t[m-1],v,0);if(b>n){var r=0,h=0,g=b-n,k=1<<g;for(s.sort(
function(w,C){return v[C.s]-v[w.s]||w.f-C.f});r<o;++r){var _=s[r].s;if(v[_]>n)h+=k-(1<<b-v[_]),v[_]=n;else break}for(h>>=g;h>0;){var z=s[r].s;v[z]<n?h-=1<<n-v[z]++-
1:++r}for(;r>=0&&h;--r){var E=s[r].s;v[E]==n&&(--v[E],++h)}b=n}return{t:new re(v),l:b}},Tt=function(e,n,t){return e.s==-1?Math.max(Tt(e.l,n,t+1),Tt(e.r,n,t+1)):
n[e.s]=t},es=function(e){for(var n=e.length;n&&!e[--n];);for(var t=new ce(++n),r=0,o=e[0],s=1,i=function(d){t[r++]=d},c=1;c<=n;++c)if(e[c]==o&&c!=n)++s;else{if(!o&&
s>2){for(;s>138;s-=138)i(32754);s>2&&(i(s>10?s-11<<5|28690:s-3<<5|12305),s=0)}else if(s>3){for(i(o),--s;s>6;s-=6)i(8304);s>2&&(i(s-3<<5|8208),s=0)}for(;s--;)i(o);
s=1,o=e[c]}return{c:t.subarray(0,r),n}},an=function(e,n){for(var t=0,r=0;r<n.length;++r)t+=e[r]*n[r];return t},cs=function(e,n,t){var r=t.length,o=is(n+2);e[o]=
r,e[o+1]=r>>8,e[o+2]=e[o]^255,e[o+3]=e[o+1]^255;for(var s=0;s<r;++s)e[o+s+4]=t[s];return(o+4+r)*8},ns=function(e,n,t,r,o,s,i,c,d,l,u){we(n,u++,t),++o[256];for(var m=Ot(
o,15),f=m.t,p=m.l,v=Ot(s,15),b=v.t,h=v.l,g=es(f),k=g.c,_=g.n,z=es(b),E=z.c,M=z.n,w=new ce(19),C=0;C<k.length;++C)++w[k[C]&31];for(var C=0;C<E.length;++C)++w[E[C]&
31];for(var P=Ot(w,7),x=P.t,L=P.l,O=19;O>4&&!x[Xa[O-1]];--O);var A=l+5<<3,I=an(o,ze)+an(s,Fn)+i,F=an(o,f)+an(s,b)+i+14+3*O+an(w,x)+2*w[16]+3*w[17]+7*w[18];if(d>=
0&&A<=I&&A<=F)return cs(n,u,e.subarray(d,d+l));var R,N,Z,y;if(we(n,u,1+(F<I)),u+=2,F<I){R=sn(f,p,0),N=f,Z=sn(b,h,0),y=b;var j=sn(x,L,0);we(n,u,_-257),we(n,u+5,M-
1),we(n,u+10,O-4),u+=14;for(var C=0;C<O;++C)we(n,u+3*C,x[Xa[C]]);u+=3*O;for(var H=[k,E],V=0;V<2;++V)for(var ae=H[V],C=0;C<ae.length;++C){var te=ae[C]&31;we(n,u,
j[te]),u+=x[te],te>15&&(we(n,u,ae[C]>>5&127),u+=ae[C]>>12)}}else R=Do,N=ze,Z=Io,y=Fn;for(var C=0;C<c;++C){var Q=r[C];if(Q>255){var te=Q>>18&31;rn(n,u,R[te+257]),
u+=N[te+257],te>7&&(we(n,u,Q>>23&31),u+=Dt[te]);var Le=Q&31;rn(n,u,Z[Le]),u+=y[Le],Le>3&&(rn(n,u,Q>>5&8191),u+=It[Le])}else rn(n,u,R[Q]),u+=N[Q]}return rn(n,u,R[256]),
u+N[256]},Bo=new Lt([65540,131080,131088,131104,262176,1048704,1048832,2114560,2117632]),Ro=new re(0),No=function(e,n,t,r,o,s){var i=s.z==null?e.length:s.z,c=new re(
r+i+5*(1+Math.ceil(i/7e3))+o),d=c.subarray(r,c.length-o),l=s.l,u=(s.r||0)&7,m=s.w||0;if(n){u&&(d[0]=s.r>>3);for(var f=Bo[n-1],p=f>>13,v=f&8191,b=(1<<t)-1,h=s.p||
new ce(32768),g=s.h||new ce(b+1),k=Math.ceil(t/3),_=2*k,z=function($n){return(e[$n]^e[$n+1]<<k^e[$n+2]<<_)&b},E=new Lt(25e3),M=new ce(288),w=new ce(32),C=0,P=0,
x=s.i||0,L=0,O=m;x+2<i;++x){var A=z(x),I=x&32767,F=g[A];if(h[I]=F,g[A]=I,m<=x){var R=i-x;if((C>7e3||L>24576)&&(R>423||!l)){u=ns(e,d,0,E,M,w,P,L,O,x-O,u),L=C=P=0,
O=x;for(var N=0;N<286;++N)M[N]=0;for(var N=0;N<30;++N)w[N]=0}var Z=2,y=0,j=v,H=I-F&32767;if(R>2&&A==z(x-H))for(var V=Math.min(p,R)-1,ae=Math.min(32767,x),te=Math.
min(258,R);H<=ae&&--j&&I!=F;){if(e[x+Z]==e[x+Z-H]){for(var Q=0;Q<te&&e[x+Q]==e[x+Q-H];++Q);if(Q>Z){if(Z=Q,y=H,Q>V)break;for(var Le=Math.min(H,Q-2),Ft=0,N=0;N<Le;++N){
var Hn=x-H+N&32767,gs=h[Hn],qt=Hn-gs&32767;qt>Ft&&(Ft=qt,F=Hn)}}}I=F,F=h[I],H+=I-F&32767}if(y){E[L++]=268435456|At[Z]<<18|Ka[y];var Ht=At[Z]&31,Ut=Ka[y]&31;P+=Dt[Ht]+
It[Ut],++M[257+Ht],++w[Ut],m=x+Z,++C}else E[L++]=e[x],++M[e[x]]}}for(x=Math.max(x,m);x<i;++x)E[L++]=e[x],++M[e[x]];u=ns(e,d,l,E,M,w,P,L,O,x-O,u),l||(s.r=u&7|d[u/
8|0]<<3,u-=7,s.h=g,s.p=h,s.i=x)}else{for(var ys=Math.max(i,m+l),x=m;x<ys;x+=65535){var Un=x+65535;Un>=i&&(d[u/8|0]=l,Un=i),u=cs(d,u+1,e.subarray(x,Un))}s.i=i}return ls(
c,0,r+is(u)+o)},Fo=(function(){for(var e=new Int32Array(256),n=0;n<256;++n){for(var t=n,r=9;--r;)t=(t&1&&-306674912)^t>>>1;e[n]=t}return e})(),qo=function(){var e=-1;
return{p:function(n){for(var t=e,r=0;r<n.length;++r)t=Fo[t&255^n[r]]^t>>>8;e=t},d:function(){return~e}}};var Ho=function(e,n,t,r,o){if(!o&&(o={l:1},n.dictionary)){var s=n.dictionary.subarray(-32768),i=new re(s.length+e.length);i.set(s),i.set(e,s.length),e=i,o.w=s.length}
return No(e,n.level==null?6:n.level,n.mem==null?o.l?Math.ceil(Math.max(8,Math.min(13,Math.log(e.length)))*1.5):20:12+n.mem,t,r,o)},jt=function(e,n){var t={};for(var r in e)
t[r]=e[r];for(var r in n)t[r]=n[r];return t};var K=function(e,n,t){for(;t;++n)e[n]=t,t>>>=8},Ce=function(e,n,t){for(;t;++n)t-=e[n]=t%256,t/=256};function Uo(e,n){return Ho(e,n||{},0,0)}var us=function(e,n,t,r){for(var o in e){var s=e[o],i=n+o,c=r;Array.isArray(s)&&(c=jt(r,s[1]),s=s[0]),ArrayBuffer.isView(s)?t[i]=[s,c]:(t[i+="/"]=[new re(0),c],
us(s,i,t,r))}},ts=typeof TextEncoder<"u"&&new TextEncoder,$o=typeof TextDecoder<"u"&&new TextDecoder,Go=0;try{$o.decode(Ro,{stream:!0}),Go=1}catch{}function qn(e,n){if(n){for(var t=new re(e.length),r=0;r<e.length;++r)t[r]=e.charCodeAt(r);return t}if(ts)return ts.encode(e);for(var o=e.length,s=new re(e.length+
(e.length>>1)),i=0,c=function(u){s[i++]=u},r=0;r<o;++r){if(i+5>s.length){var d=new re(i+8+(o-r<<1));d.set(s),s=d}var l=e.charCodeAt(r);l<128||n?c(l):l<2048?(c(192|
l>>6),c(128|l&63)):l>55295&&l<57344?(l=65536+((l&1023)<<10)|e.charCodeAt(++r)&1023,c(240|l>>18),c(128|l>>12&63),c(128|l>>6&63),c(128|l&63)):(c(224|l>>12),c(128|
l>>6&63),c(128|l&63))}return ls(s,0,i)}var ps=function(e){var n=0;if(e)for(var t in e){var r=e[t].length;n+=r+4}return n>65535&&Re(9),n},zt=function(e,n,t){return Math.max(e,n,t)>4294967295?t<0?20:28:
0},rs=function(e,n,t,r,o,s,i,c){var d=r.length,l=c&&c.length,u=t.extra,m=t.size;u&&u[1]&&Re(9),K(e,n,i>=0?33639248:67324752),n+=4,i>=0&&(e[n++]=20,e[n++]=t.os),
e[n]=20,n+=2,e[n++]=t.flag<<1|(s<0&&8),e[n++]=o&&8,e[n++]=t.compression,e[n++]=t.compression>>8;var f=new Date(t.mtime==null?Date.now():t.mtime),p=f.getFullYear()-
1980;if((p<0||p>119)&&Re(10),K(e,n,p<<25|f.getMonth()+1<<21|f.getDate()<<16|f.getHours()<<11|f.getMinutes()<<5|f.getSeconds()>>1),n+=4,s>=0){var v=zt(m,s,i);if(v){
var b=new re(v-4);u=jt(u||{},{1:b}),Ce(b,0,m),Ce(b,8,s),i>=0&&(Ce(b,16,i),i=4294967295),m=s=4294967295}K(e,n,t.crc),K(e,n+4,s),K(e,n+8,m)}K(e,n+12,d),K(e,n+14,ps(
u)),n+=16,i>=0&&(K(e,n,l),K(e,n+6,t.attrs),K(e,n+10,i),n+=14),e.set(r,n),n+=d;for(var h in u){var g=u[h],k=g.length;K(e,n,+h),K(e,n+2,k),e.set(g,n+4),n+=4+k}return l&&
(e.set(c,n),n+=l),n},Wo=function(e,n){return e>65535||n>4294967295?98:22},Vo=function(e,n,t,r,o,s){(r>65535||s>4294967295)&&(K(e,n,101075792),e[n+4]=44,e[n+12]=
e[n+14]=45,Ce(e,n+24,r),Ce(e,n+32,r),Ce(e,n+40,o),Ce(e,n+48,s),K(e,n+56,117853008),Ce(e,n+64,n+t),e[n+72]=1,r=65535,o=s=4294967295,n+=76),K(e,n,101010256),K(e,n+
8,r),K(e,n+10,r),K(e,n+12,o),K(e,n+16,s)};function ds(e,n){n||(n={});var t=Object.create(null),r=[];us(e,"",t,n);var o=0,s=0;for(var i in t){var c=t[i],d=c[0],l=c[1],u=l.level==0?0:8,m=qn(i),f=m.length,
p=l.comment,v=p&&qn(p),b=v?v.length:0,h=ps(l.extra);f>65535&&Re(11),b>65535&&Re(15);var g=u?Uo(d,l):d,k=g.length,_=qo();_.p(d),r.push(jt(l,{size:d.length,crc:_.
d(),c:g,f:m,m:v,u:f!=i.length||v&&p.length!=b,o,compression:u}));var z=30+f+h+zt(d.length,k,-1)+k;s+=z+46+f+h+zt(d.length,k,o)+b,o+=z}for(var E=new re(s+Wo(r.length,
o)),M=o,w=s-o,C=0;C<r.length;++C){var m=r[C];E.set(m.c,rs(E,m.o,m,m.f,m.u,m.c.length,-1)),o=rs(E,o,m,m.f,m.u,m.c.length,m.o,m.m)}return Vo(E,o,0,r.length,w,M),E}var Zo=[{value:"summary",kind:"summary",label:"One-page Summary",icon:"scroll-text"},{value:"pdd",kind:"pdd",label:"Design Doc",icon:"file-text"},{value:"common",
kind:"common",label:"Shared Standards",icon:"file-stack"},{value:"learn",kind:"learn",label:"Learn",icon:"graduation-cap"},{value:"curriculum",kind:"curriculum",
label:"Curriculum",icon:"book-marked"},{value:"json",kind:"program-json",label:"For ACE (program.json)",icon:"braces",muted:!0}];function Yo({items:e}){let[n,t]=B(
e[0]&&e[0].id),[r,o]=B({});ie(()=>{let u=0,m=()=>{u=0;let p=Math.min(220,window.innerHeight/5),v=e[0]&&e[0].id;for(let b of e){let h=document.getElementById(b.id);
h&&h.getBoundingClientRect().top<=p&&(v=b.id)}t(v)},f=()=>{u||(u=requestAnimationFrame(m))};return document.addEventListener("scroll",f,{capture:!0,passive:!0}),
m(),()=>{document.removeEventListener("scroll",f,{capture:!0}),u&&cancelAnimationFrame(u)}},[e]);let s=e,i=Math.min(...e.map(u=>u.level));if(e.filter(u=>u.level===
i).length===1&&e.length>1&&(s=e.filter(u=>u.level>i)),s.length<2)return a("div",{class:"toc"});let c=Math.min(...s.map(u=>u.level)),d=[];s.filter(u=>u.level<=c+
1).forEach(u=>{u.level===c||!d.length||d[d.length-1].head.level!==c?d.push({head:u,kids:[]}):d[d.length-1].kids.push(u)});let l=(u,m)=>{u.preventDefault();let f=document.
getElementById(m);f&&f.scrollIntoView({behavior:"smooth",block:"start"}),t(m)};return a("nav",{class:"toc","aria-label":"Contents"},a("div",{class:"toc-title"},
"Contents"),a("ol",null,d.map(u=>{let m=u.head.id===n||u.kids.some(p=>p.id===n),f=u.kids.length>0&&(r[u.head.id]!=null?r[u.head.id]:m);return a("li",{class:"toc\
-group"+(m?" here":"")},a("div",{class:"toc-row toc-l0"+(n===u.head.id?" on":"")},a("a",{href:"#"+u.head.id,onClick:p=>l(p,u.head.id)},u.head.text),u.kids.length?
a("button",{type:"button",class:"toc-fold"+(f?" open":""),"aria-expanded":f?"true":"false","aria-label":(f?"Hide":"Show")+" the subsections of "+u.head.text,onClick:()=>o(
Object.assign({},r,{[u.head.id]:!f}))},a(T,{name:"chevron-right",size:14})):null),f?a("ol",null,u.kids.map(p=>a("li",{class:"toc-row toc-l1"+(n===p.id?" on":"")},
a("a",{href:"#"+p.id,onClick:v=>l(v,p.id)},p.text)))):null)})))}function Qo({text:e}){let n=X(()=>e.replace(/[&<>]/g,t=>({"&":"&amp;","<":"&lt;",">":"&gt;"})[t]).
replace(/("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false|null)\b|(-?\d+(?:\.\d+)?)/g,(t,r,o,s,i)=>r?o?`<span class="j-key">${r}</span>${o}`:`<span class="j-str">${r}</\
span>`:s?`<span class="j-lit">${s}</span>`:`<span class="j-num">${i}</span>`),[e]);return a("pre",{class:"json-view"},a("code",{dangerouslySetInnerHTML:{__html:n}}))}
function fs({ctx:e}){let{lib:n,records:t,params:r,G:o}=e,s=Mt(e),[i,c]=B(!1),[d,l]=B(!1),[u,m]=B(!1),f=s?s.key:"",p=X(()=>{try{return{pack:o.buildInputPack(t,f,
{libraryVersion:e.libraryVersion})}}catch(A){return{error:oe(A,"write the documents")}}},[t,f]),v=X(()=>Cn(o,n,t,f),[n,t,f]),b=X(()=>p.pack?va(p.pack,s):[],[p]),
h=Zo.filter(A=>b.some(I=>I.kind===A.kind)),g=h.find(A=>A.value===r.doc)||h[0],k=g?b.find(A=>A.kind===g.kind):null,_=X(()=>k&&g.kind!=="program-json"?Bn(k.text):
[],[k]),z=X(()=>Fa(_,3),[_]),E=!!(e.canopy.host&&e.canopy.host.available),M=_a(E);if(p.error)return a("div",{class:"builder"},a(Nn,{ctx:e,program:s,view:"previe\
w"}),a("main",{class:"page page-narrow"},a(_e,{tone:"error",title:"The documents could not be written"},p.error)));async function w(){try{await e.canopy.download(
k.name,k.mime,k.text)}catch(A){se(oe(A,"download "+k.name))}}function C(){let A={};return b.forEach(I=>{A[I.name]=qn(I.text)}),ds(A,{level:6,mtime:new Date("202\
6-01-01T00:00:00Z")})}async function P(){let A=On(s.name+" "+s.version)+"-build-pack.zip";try{await e.canopy.download(A,"application/zip",C())}catch(I){se(oe(I,
"download the build pack"))}}async function x(){if(!E){c(!0);return}l(!0);try{await ha(o,e.canopy,t,s.key,{programId:s.key,libraryVersion:e.libraryVersion}),se(
"ace-web is starting the build run for "+s.name+" "+s.version+".","success")}catch(A){se(oe(A,"start the build run"))}finally{l(!1)}}let L=A=>e.setParams(Object.
assign({},r,{program:s.key,view:"preview",doc:A,build:""})),O=ka(p.pack.program_json);return a("div",{class:"builder"},a(Nn,{ctx:e,program:s,view:"preview"}),a(
Ct,{ctx:e,program:s}),a("div",{class:"page-band"},a("div",{class:"ready"},a("div",{class:"ready-text"},a("div",{class:"ready-title"},a(T,{name:"circle-check",size:20}),
"Review and build ",s.name," ",s.version),a("div",{class:"ready-sub ready-docs"},Rn),a("div",{class:"ready-sub"},W(v.componentsOn,"component"),", ",W(v.forms.length,
"form"),", ",W(v.lessons.length,"Learn lesson"),", ",W(v.roles.length,"role"),"."),a("div",{class:"ready-left",role:"note"},a("span",{class:"ready-left-words"},
Et),O.total?a("button",{type:"button",class:"link-btn","aria-expanded":u?"true":"false",onClick:()=>m(!u)},u?"Hide the list":"Show what is on default"):null),u?
a("div",{class:"ready-left-more"},a("p",{class:"muted-sm"},O.words,'. Each reads "To decide" in the design doc.'),a("ul",{class:"ready-left-list"},O.settings.map(
A=>a("li",null,a("strong",null,A.component,":")," ",A.labels.join(", "))))):null,i?a("div",{class:"how-line",role:"note"},a(T,{name:"info",size:14}),a("span",null,
ba," ",a("a",{href:e.aceWebUrl,target:"_blank",rel:"noopener noreferrer",class:"how-link"},"Open ace-web",a(T,{name:"external-link",size:12})))):null),a("div",{
class:"row-gap ready-actions"},[M.secondary,M.primary].map((A,I)=>a(G,{key:A.id,variant:I?"primary":A.id==="how-builds-start"?"ghost":"secondary",size:I?"lg":"m\
d",icon:A.icon,busy:A.id==="start-run"&&d,"aria-expanded":A.id==="how-builds-start"?i?"true":"false":void 0,onClick:A.id==="start-run"?x:A.id==="download-pack"?
P:()=>c(!i)},A.label))))),a("div",{class:"doc-toolbar"},a("div",{class:"doc-toolbar-inner"},a(In,{label:"Documents",value:g&&g.value,onChange:L,tabs:h}),a("div",
{class:"row-gap"},a(G,{icon:"download",onClick:w,title:k.name},"Download This Document")))),a("div",{class:"doc-grid"+(g.kind==="program-json"?" doc-grid-wide":
"")},g.kind==="program-json"?null:a(Yo,{items:z}),a("article",{class:"doc-paper","aria-label":k.title},a("div",{class:"doc-meta"},a("span",{class:"doc-kind"},a(
T,{name:g.icon,size:14}),k.title),a("span",{class:"muted-sm"},(k.text.length/1024).toFixed(0)," kB · generated from the library, no model involved")),g.kind===
"program-json"?a(Qo,{text:k.text}):a(Pe,{blocks:_,class:"doc"}))))}var Ne={form:{label:"Forms",one:"Form",icon:"clipboard-list"},lesson:{label:"Lessons",one:"Lesson",icon:"graduation-cap"},script:{label:"Scripts",one:"Script",icon:"\
messages-square"},coaching_session:{label:"Sessions",one:"Coaching session",icon:"calendar"},curriculum_intro:{label:"Curriculum introductions",one:"Curriculum \
introduction",icon:"book-marked"},instrument:{label:"Instruments",one:"Instrument",icon:"ruler"},standard:{label:"Standards",one:"Standard",icon:"shield-check"},
shared_section:{label:"Shared sections",one:"Shared section",icon:"file-stack"}};function on(e){return/^reconstructed/.test(e||"")?"warning":e==="revised"?"info":
"neutral"}var hs="Rebuilt from Sophie Feintuch's emails; confirm the wording with her.";function Bt(e){return/^reconstructed/.test(e||"")?"To confirm":e==="revi\
sed"?"Revised":"Baseline"}function Rt(e,n){return(n.used_by||[]).map(t=>{if(e.byKey.components[t])return{key:t,label:e.byKey.components[t].name,component:t};let r=e.
byKey.variants[t];return r?{key:t,label:(e.byKey.components[r.component]||{}).name+": "+r.name,component:r.component}:{key:t,label:t,component:t}})}function Jo(e,n){
let t=new Set;return Rt(e,n).filter(r=>t.has(r.component)?!1:t.add(r.component)).map(r=>({key:r.component,label:(e.byKey.components[r.component]||{}).name||r.label}))}
var ms=Object.keys(Ne);function Xo({ctx:e,block:n,onClose:t}){let{lib:r}=e,[o,s]=B(!1),[i,c]=B(n.body||""),[d,l]=B(!1),u=Ne[n.type]||{one:n.type,icon:"circle-do\
t"},m=Rt(r,n),f=r.blocks.filter(h=>h.revision_of===n.key),p=n.revision_of?r.byKey.blocks[n.revision_of]:null,v=n.program&&r.byKey.programs[n.program]?r.byKey.programs[n.
program].name+" "+r.byKey.programs[n.program].version:n.program;async function b(){if(n.id==null){se("This block has no record id, so it cannot be saved from he\
re.");return}l(!0);try{await e.act("update_blocks",{record:n.id,input:{body:i}}),e.setRecords(h=>Object.assign({},h,{blocks:(h.blocks||[]).map(g=>g.key===n.key?
Object.assign({},g,{body:i,updated_at:new Date().toISOString()}):g)})),se(n.title+" saved.","success"),s(!1)}catch(h){se(oe(h,"save "+n.title))}finally{l(!1)}}return a(
tn,{open:!0,onClose:t,width:"min(720px, 92vw)",subtitle:a(ee,null,a(T,{name:u.icon,size:14}),u.one),title:n.title,footer:e.isEditor?o?a(ee,null,a("span",{class:"\
muted-sm"},"Markdown. ",a("code",null,"{{tokens}}")," are filled in per program."),a("div",{class:"row-gap"},a(G,{variant:"ghost",onClick:()=>{c(n.body||""),s(!1)},
disabled:d},"Cancel"),a(G,{variant:"primary",icon:"check",busy:d,onClick:b},"Save Changes"))):a(ee,null,a("span",{class:"muted-sm"},"Changes apply to every prog\
ram that uses this block."),a(G,{icon:"pencil",onClick:()=>s(!0)},"Edit Text")):a("span",{class:"muted-sm"},a(T,{name:"eye",size:13})," Read only. Editors can c\
hange the text.")},a("div",{class:"detail-meta"},a("div",null,a("span",{class:"dm-k"},"Status"),a(ne,{tone:on(n.status),title:on(n.status)==="warning"?hs:void 0},
Bt(n.status))),a("div",null,a("span",{class:"dm-k"},"Reference"),a("code",null,n.key)),v?a("div",null,a("span",{class:"dm-k"},"Program"),a("span",null,v)):null,
p?a("div",null,a("span",{class:"dm-k"},"Revises"),a("span",null,p.title)):null),n.summary?a("p",{class:"detail-summary"},n.summary):null,a("div",{class:"detail-\
section"},a("div",{class:"detail-label"},"Used by"),a("div",{class:"tag-row"},m.length?m.map(h=>a("span",{class:"tag",key:h.key},h.label)):a("span",{class:"mute\
d-sm"},"Every program"))),f.length?a("div",{class:"detail-section"},a("div",{class:"detail-label"},"Revisions"),a("div",{class:"tag-row"},f.map(h=>a("span",{class:"\
tag",key:h.key,title:"Reference "+h.key},h.key.split("@")[1]," · ",Bt(h.status))))):null,n.source?a("div",{class:"detail-source"},a(T,{name:"history",size:13}),
n.source):null,a("div",{class:"detail-section"},a("div",{class:"detail-label"},"Text"),o?a("textarea",{class:"block-editor",value:i,onInput:h=>c(h.currentTarget.
value),"aria-label":"Text of "+n.title,"data-autofocus":!0,spellcheck:!0}):a("div",{class:"detail-body"},a(Pe,{text:n.body}))))}function Ko({ctx:e}){let{lib:n,params:t}=e,
[r,o]=B(""),[s,i]=B(t.type||""),[c,d]=B(""),[l,u]=B(!1),[m,f]=B(null),p=n.blocks.filter(_=>l||!_.program&&!_.revision_of).slice().sort((_,z)=>ms.indexOf(_.type)-
ms.indexOf(z.type)||(_.order||0)-(z.order||0)||_.key.localeCompare(z.key)),v={};p.forEach(_=>{v[_.type]=(v[_.type]||0)+1});let b=r.trim().toLowerCase(),h=p.filter(
_=>(!s||_.type===s)&&(!c||on(_.status)===c)&&(!b||(_.title+" "+_.key+" "+(_.summary||"")+" "+Rt(n,_).map(z=>z.label).join(" ")).toLowerCase().indexOf(b)>=0)),g=h.
slice(0,200),k=m?n.byKey.blocks[m]:null;return a("div",null,a("div",{class:"filters"},a("div",{class:"search"},a(T,{name:"search",size:16}),a("input",{type:"sea\
rch",placeholder:"Search titles, summaries and where used",value:r,onInput:_=>o(_.currentTarget.value),"aria-label":"Search building blocks"})),a("div",{class:"\
select select-sm"},a("select",{"aria-label":"Status",value:c,onChange:_=>d(_.currentTarget.value)},a("option",{value:""},"Any status"),a("option",{value:"neutra\
l"},"Baseline"),a("option",{value:"info"},"Revised"),a("option",{value:"warning"},"To confirm")),a(T,{name:"chevron-down",size:14,class:"select-caret"})),a("lab\
el",{class:"check"},a("input",{type:"checkbox",checked:l,onChange:_=>u(_.currentTarget.checked)}),a("span",null,"Include program-specific versions"))),a("div",{
class:"type-chips",role:"group","aria-label":"Type"},a("button",{type:"button",class:"chip"+(s?"":" on"),"aria-pressed":s?"false":"true",onClick:()=>i("")},"All\
 ",a("span",{class:"chip-count"},p.length)),Object.keys(Ne).filter(_=>v[_]).map(_=>a("button",{type:"button",class:"chip"+(s===_?" on":""),"aria-pressed":s===_?
"true":"false",onClick:()=>i(s===_?"":_)},a(T,{name:Ne[_].icon,size:13}),Ne[_].label,a("span",{class:"chip-count"},v[_])))),a("div",{class:"result-count"},h.length===
p.length?`${h.length} building blocks`:`Showing ${h.length} of ${p.length}`),g.length?a("ul",{class:"block-list"},g.map(_=>{let z=Ne[_.type]||{one:_.type,icon:"\
circle-dot"},E=Jo(n,_);return a("li",{key:_.key},a("button",{type:"button",class:"block-row",onClick:()=>f(_.key)},a("span",{class:"block-icon"},a(T,{name:z.icon,
size:16})),a("span",{class:"block-main"},a("span",{class:"block-title-row"},a("span",{class:"block-title"},_.title)),_.summary?a("span",{class:"block-summary"},
_.summary):null),a("span",{class:"block-used"},E.length?E.slice(0,2).map(M=>a("span",{class:"tag tag-sm"},M.label)):a("span",{class:"tag tag-sm tag-quiet"},"Eve\
ry program"),E.length>2?a("span",{class:"muted-sm"},"+",E.length-2):null),a("span",{class:"block-status"},_.status&&_.status!=="baseline"?a(ne,{tone:on(_.status),
title:on(_.status)==="warning"?hs:void 0},Bt(_.status)):a("span",{class:"muted-sm"},z.one)),a(T,{name:"chevron-right",size:16,class:"block-chev"})))})):a(jn,{title:"\
Nothing matches"},"Try another word, or clear the type and status filters."),k?a(Xo,{ctx:e,block:k,onClose:()=>f(null),key:k.key}):null)}function ei({ctx:e,component:n,
onClose:t}){let{lib:r}=e;return a(tn,{open:!0,onClose:t,width:"min(760px, 92vw)",subtitle:a(ee,null,a(T,{name:n.icon,size:14}),(r.byKey.phases[n.phase]||{}).name),
title:n.name},a("p",{class:"detail-summary"},n.description),a("div",{class:"detail-meta"},a("div",null,a("span",{class:"dm-k"},"Switching off"),a("span",null,n.
required?"Always on":"Optional",n.required_confirmed?"":" (to confirm)")),a("div",null,a("span",{class:"dm-k"},"Reference"),a("code",null,n.code," · ",n.key))),
a("p",{class:"muted-sm"},n.required_basis),n.variants.map(o=>{let s=r.byKey.variants[o];return a("section",{class:"variant-detail",key:o},a("div",{class:"varian\
t-detail-head"},a("h3",null,s.name),/named only/.test(s.status)?a(ne,null,"Not yet specified"):null,a("code",{class:"ref",title:"Reference"},s.key)),a("p",{class:"\
variant-when"},a("strong",null,"When to choose:")," ",s.when_to_choose),s.summary?a("p",{class:"muted"},s.summary):null,a("div",{class:"adds"},["forms","roles",
"lessons","payments"].map(i=>(s.adds[i]||[]).length?a("div",{class:"adds-row"},a("span",{class:"dm-k"},i.charAt(0).toUpperCase()+i.slice(1)),a("div",{class:"tag\
-row"},s.adds[i].map(c=>a("span",{class:"tag tag-sm"},c)))):null)),s.choices.length?a("div",{class:"md-table-wrap"},a("table",{class:"md-table choice-table"},a(
"thead",null,a("tr",null,a("th",null,"Setting"),a("th",null,"Kind"),a("th",null,"Allowed values"))),a("tbody",null,s.choices.map(i=>{let c=r.byKey.choices[i];return a(
"tr",null,a("td",null,c.label),a("td",null,a("span",{class:"kind"},c.kind.replace("_"," "))),a("td",null,c.allowed_values||c.help))})))):null)}))}function ni({ctx:e}){
let{lib:n}=e,[t,r]=B(null);return a("div",{class:"catalogue"},n.phases.map((o,s)=>a("section",{class:"cat-phase",key:o.key},a("div",{class:"cat-phase-head"},a("\
span",{class:"phase-num "+Te[o.key]},s+1),a("h2",null,o.name),a("span",{class:"muted-sm"},o.components.length," components")),a("div",{class:"cat-grid"},o.components.
map(i=>{let c=n.byKey.components[i],d=c.variants.reduce((l,u)=>l+n.byKey.variants[u].choices.length,0);return a("button",{type:"button",class:"cat-card",onClick:()=>r(
i)},a("span",{class:"comp-icon "+Te[c.phase]},a(T,{name:c.icon,size:18})),a("span",{class:"cat-main"},a("span",{class:"cat-name"},c.name,c.required?a(T,{name:"l\
ock",size:12,class:"cat-lock",label:"Always on"}):null),a("span",{class:"cat-purpose"},c.purpose),a("span",{class:"cat-meta"},c.variants.length===1?"One way to \
run it":c.variants.length+" ways to run it"," · ",d," settings")))})))),t?a(ei,{ctx:e,component:n.byKey.components[t],onClose:()=>r(null)}):null)}function ti({
ctx:e}){let{lib:n}=e,[t,r]=B(null),o={};return n.openQuestions.forEach(s=>{(o[s.group||"Other"]=o[s.group||"Other"]||[]).push(s)}),a("div",{class:"questions"},Object.
keys(o).map(s=>a("section",{class:"q-group",key:s},a("h2",{class:"q-group-title"},s.charAt(0).toUpperCase()+s.slice(1)," ",a("span",{class:"muted-sm"},o[s].length)),
a("ul",{class:"q-list"},o[s].map(i=>a("li",{class:"q-item",key:i.key},a("button",{type:"button",class:"q-row","aria-expanded":t===i.key?"true":"false",onClick:()=>r(
t===i.key?null:i.key)},a("span",{class:"q-title"},i.title.replace(/[:\s]+$/,"")),a("span",{class:"q-tags"},i.components.slice(0,2).map(c=>a("span",{class:"tag t\
ag-sm"},(n.byKey.components[c]||{}).name||c))),a(ne,{tone:i.status==="settled"?"success":"marigold"},i.status==="settled"?"Settled":"Open"),a(T,{name:t===i.key?
"chevron-down":"chevron-right",size:16})),t===i.key?a("div",{class:"q-body"},a(Pe,{text:i.body}),a("div",{class:"ref"},"Reference ",i.key),i.source?a("div",{class:"\
detail-source"},a(T,{name:"history",size:13}),i.source):null):null))))))}function vs({ctx:e}){let{lib:n,params:t}=e,r=t.tab||"blocks",o=n.blocks.filter(s=>!s.program&&
!s.revision_of).length;return a("main",{class:"page"},a("header",{class:"page-head"},a("div",null,a("div",{class:"eyebrow"},"Library"),a("h1",{class:"page-title"},
"Content for every program"),a("p",{class:"page-sub"},"The building blocks programs are made from: forms, Learn lessons, scripts, coaching sessions, instruments\
, Standards and shared sections. Change a block once and every program that uses it follows."),a(Be,{ctx:e}))),a(In,{label:"Library sections",value:r,onChange:s=>e.
setParams({tab:s==="blocks"?"":s}),tabs:[{value:"blocks",label:"Building Blocks",icon:"layers",count:o},{value:"components",label:"Components",icon:"layout-grid",
count:n.components.length},{value:"questions",label:"Open Questions",icon:"circle-help",count:n.openQuestions.filter(s=>s.status!=="settled").length}]}),a("div",
{class:"tab-panel"},r==="components"?a(ni,{ctx:e}):r==="questions"?a(ti,{ctx:e}):a(Ko,{ctx:e})))}var ln=typeof window<"u"&&!!window.CANOPY_DV;function ri(){let e=document.documentElement;if(ln)return;let n=window.matchMedia?window.matchMedia("(prefers-color\
-scheme: dark)"):null,t=()=>e.classList.toggle("dark",!!(n&&n.matches));t(),n&&n.addEventListener&&n.addEventListener("change",t)}function Nt({page:e,ctx:n}){if(ln)
return null;let t=(r,o,s)=>a("a",{href:"#",class:"appbar-link"+(e===r||r==="programs"&&e==="program"?" on":""),"aria-current":e===r?"page":void 0,onClick:i=>{i.
preventDefault(),n.go(r,{})}},a(T,{name:s,size:16}),o);return a("header",{class:"appbar"},a("div",{class:"appbar-inner"},a("a",{href:"#",class:"brand",onClick:r=>{
r.preventDefault(),n.go("programs",{})}},a("span",{class:"brand-mark"},a(T,{name:"layers",size:16})),a("span",{class:"brand-name"},"PovGrad Library")),a("nav",{
class:"appbar-nav","aria-label":"App"},t("programs","Programs","layout-grid"),t("library","Library","library"))))}function ai({progress:e}){return a("div",{class:"\
loading-screen"},a("div",{class:"loading-card"},a("span",{class:"brand-mark brand-mark-lg"},a(T,{name:"layers",size:22})),a("div",{class:"loading-title"},"Loadi\
ng the library"),a("div",{class:"progress",role:"progressbar","aria-valuemin":0,"aria-valuemax":100,"aria-valuenow":Math.round(e*100)},a("span",{style:{width:Math.
max(6,e*100)+"%"}})),a("div",{class:"loading-sub"},"Components, variants, choices, building blocks and programs")))}function si({canopy:e}){let n=e.app,t=mt(e),
[r,o]=B(document.body.getAttribute("data-page")||"programs"),[s,i]=B(Object.assign({},n.params||{})),[c,d]=B(String((n.params||{}).linked||"")),[l,u]=B(null),[m,
f]=B(0),[p,v]=B(null),[b,h]=B({pending:0,saving:0,error:null,savedAt:null}),g=me(null);g.current=l;let k=me({}),_=n.roles||[],z=_.indexOf("editor")>=0||_.indexOf(
"owner")>=0||_.indexOf("admin")>=0,E=n.settings||{},M=mr(()=>{v(null),ra(n,f).then(u).catch(O=>v(oe(O,"load the library")))},[]);ie(M,[]);let w=X(()=>ga({delay:700,
onState:O=>{h(O),O.error&&se(oe({message:O.error},"save your change"))}}),[]),C=X(()=>l?it(l):null,[l]),P={canopy:e,app:n,G:lt,page:r,params:s,records:l,lib:C,isEditor:z,
saveState:b,libraryVersion:E.library_version||"",runFromHint:E.run_from_hint||"",aceWebUrl:wa(E),libraryOwner:String(E.library_owner||"").trim(),framed:t,linked:c,
go(O,A){if(O===r){x(A),window.scrollTo(0,0);return}if(t){o(O),x(A,!0);return}try{e.open(O,A||{})}catch(I){se(oe(I,"open that page"))}},async useProgram(O){try{await ca(
e,O),d(O.key),se(O.name+" "+O.version+" is now this opportunity's program.","success"),P.go("program",{program:O.key})}catch(A){se(oe(A,"use this program"))}},setParams:x,
setRecords:u,reload:M,updateProgramComponent(O){if(u(I=>ft(I,O)),!z)return;let A=O.program+"/"+O.component;w.save(A,async()=>{let I=(g.current.program_components||
[]).find(Z=>Z.program===O.program&&Z.component===O.component)||O,F=oa(I);if(I.id!=null)return n.act("update_program_components",{record:I.id,input:F});let R=await n.
act("create_program_components",{input:F}),N=R&&(R.id!=null?R.id:R.record&&R.record.id);return N!=null&&u(Z=>ft(Z,Object.assign({},(Z.program_components||[]).find(
y=>y.program===O.program&&y.component===O.component),{id:N}))),R}),w.save("date/"+O.program,async()=>{let I=Xe(),F=da(g.current,O.program,I);return F&&(await n.
act(F.action,{record:F.record,input:F.input}),u(R=>Object.assign({},R,{programs:(R.programs||[]).map(N=>N.key===O.program?Object.assign({},N,{changed_on:I}):N)}))),
null})},updateProgram(O,A){u(I=>Sa(I,O,A)),z&&w.save("program/"+O,async()=>{let I=(g.current.programs||[]).find(R=>R.key===O);if(!I||I.id==null)return null;let F={};
return["coach_display_name","group_display_name","curriculum","curriculum_title"].forEach(R=>{F[R]=I[R]==null?"":I[R]}),F.changed_on=Xe(),n.act("update_programs",
{record:I.id,input:F})})},replaceProgramRows(O,A,I){let F=(y,j)=>(Number(y.number!=null?y.number:y.order)||0)-(Number(j.number!=null?j.number:j.order)||0),R=(g.
current[A]||[]).filter(y=>y.program===O).sort(F),N=A+"/"+O,Z=R.slice(I.length).map(y=>y.id).filter(y=>y!=null);k.current[N]=(k.current[N]||[]).concat(Z),u(y=>gt(
y,O,A,I)),z&&w.save(N,async()=>{let y=(g.current[A]||[]).filter(V=>V.program===O).sort(F),j=[];for(let V=0;V<y.length;V++){let ae=Object.assign({},y[V]);delete ae.
id,delete ae.created_at,delete ae.updated_at,delete ae.created_by,y[V].id!=null?await n.act("update_"+A,{record:y[V].id,input:ae}):j.push({i:V,input:ae})}if(j.length){
let V=await n.createMany("create_"+A,j.map(te=>te.input)),ae={};j.forEach((te,Q)=>{ae[te.i]=V[Q].id}),u(te=>gt(te,O,A,(te[A]||[]).filter(Q=>Q.program===O).sort(
F),ae))}let H=k.current[N]||[];k.current[N]=[];for(let V of H)await n.act("delete_"+A,{record:V,input:{}});return null})},async act(O,A){return n.act(O,A)},async createMany(O,A){
return n.createMany(O,A)}};function x(O,A){let I=Object.assign({},O||{});Object.keys(I).forEach(R=>{(I[R]==null||I[R]==="")&&delete I[R]});let F=A||(I.view||"")!==
(s.view||"")||(I.build||"")!==(s.build||"");i(I),F&&requestAnimationFrame(()=>{let R=document.getElementById("app");R&&R.scrollIntoView&&R.scrollIntoView({block:"\
start"})}),ua(e)&&e.page.setParams(I).catch(()=>{})}if(p)return a("div",{class:"shell"+(ln?" no-appbar":"")},a(Nt,{page:r,ctx:P}),a("main",{class:"page page-nar\
row"},a(_e,{tone:"error",title:"The library did not load",action:a(G,{icon:"history",onClick:M},"Try Again")},p)),a(kt,null));if(!C)return a("div",{class:"shell"+
(ln?" no-appbar":"")},a(Nt,{page:r,ctx:P}),a(ai,{progress:m}));let L;return r==="library"?L=a(vs,{ctx:P}):r==="program"?L=s.view==="preview"?a(fs,{ctx:P}):a(Ja,
{ctx:P}):L=a(Na,{ctx:P}),a("div",{class:"shell"+(ln?" no-appbar":"")},a(Nt,{page:r,ctx:P}),L,a(kt,null))}function oi(){ri();let e=document.getElementById("app"),
n=window.canopy;if(!n){yn(a("div",{class:"page page-narrow"},a(_e,{tone:"error",title:"This page runs inside canopy"},"Open it from the PovGrad content library \
app in your canopy workspace.")),e);return}let t=()=>yn(a(si,{canopy:n}),e);n.app?t():n.ready?n.ready.then(t):yn(a(ja,{label:"Waiting for canopy"}),e)}oi();})();
