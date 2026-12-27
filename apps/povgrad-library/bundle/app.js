"use strict";(()=>{var gs=Object.defineProperty;var ys=(e,n)=>{for(var t in n)gs(e,t,{get:n[t],enumerable:!0})};var mn,$,Wt,_s,ke,qt,Vt,Zt,$n,ln,Be,Yt,Vn,Gn,Wn,bs,pn={},dn=[],ws=/acit|ex(?:s|g|n|p|$)|rph|grid|ows|mnc|ntw|ine[ch]|zoo|^ord|itera/i,hn=Array.isArray;function he(e,n){
for(var t in n)e[t]=n[t];return e}function Zn(e){e&&e.parentNode&&e.parentNode.removeChild(e)}function a(e,n,t){var r,o,s,i={};for(s in n)s=="key"?r=n[s]:s=="re\
f"?o=n[s]:i[s]=n[s];if(arguments.length>2&&(i.children=arguments.length>3?mn.call(arguments,2):t),typeof e=="function"&&e.defaultProps!=null)for(s in e.defaultProps)
i[s]===void 0&&(i[s]=e.defaultProps[s]);return cn(e,i,r,o,null)}function cn(e,n,t,r,o){var s={type:e,props:n,key:t,ref:r,__k:null,__:null,__b:0,__e:null,__c:null,
constructor:void 0,__v:o??++Wt,__i:-1,__u:0};return o==null&&$.vnode!=null&&$.vnode(s),s}function K(e){return e.children}function un(e,n){this.props=e,this.context=n}function Ce(e,n){if(n==null)return e.__?Ce(e.__,e.__i+1):null;for(var t;n<e.__k.length;n++)
if((t=e.__k[n])!=null&&t.__e!=null)return t.__e;return typeof e.type=="function"?Ce(e):null}function ks(e){if(e.__P&&e.__d){var n=e.__v,t=n.__e,r=[],o=[],s=he({},
n);s.__v=n.__v+1,$.vnode&&$.vnode(s),Yn(e.__P,s,n,e.__n,e.__P.namespaceURI,32&n.__u?[t]:null,r,t??Ce(n),!!(32&n.__u),o),s.__v=n.__v,s.__.__k[s.__i]=s,er(r,s,o),
n.__e=n.__=null,s.__e!=t&&Qt(s)}}function Qt(e){if((e=e.__)!=null&&e.__c!=null)return e.__e=e.__c.base=null,e.__k.some(function(n){if(n!=null&&n.__e!=null)return e.
__e=e.__c.base=n.__e}),Qt(e)}function Ut(e){(!e.__d&&(e.__d=!0)&&ke.push(e)&&!fn.__r++||qt!=$.debounceRendering)&&((qt=$.debounceRendering)||Vt)(fn)}function fn(){
try{for(var e,n=1;ke.length;)ke.length>n&&ke.sort(Zt),e=ke.shift(),n=ke.length,ks(e)}finally{ke.length=fn.__r=0}}function Jt(e,n,t,r,o,s,i,c,d,l,u){var m,f,p,v,
_,h,b=r&&r.__k||dn,k=n.length;for(d=xs(t,n,b,d,k),m=0;m<k;m++)(p=t.__k[m])!=null&&(f=p.__i!=-1&&b[p.__i]||pn,p.__i=m,h=Yn(e,p,f,o,s,i,c,d,l,u),v=p.__e,p.ref&&f.
ref!=p.ref&&(f.ref&&Qn(f.ref,null,p),u.push(p.ref,p.__c||v,p)),_==null&&v!=null&&(_=v),4&p.__u?(d=Xt(p,d,e),f.__e&&(f.__e=null)):typeof p.type=="function"&&h!==
void 0?d=h:v&&(d=v.nextSibling),p.__u&=-7);return t.__e=_,d}function xs(e,n,t,r,o){var s,i,c,d,l,u=t.length,m=u,f=0;for(e.__k=new Array(o),s=0;s<o;s++)(i=n[s])!=
null&&typeof i!="boolean"&&typeof i!="function"?(typeof i=="string"||typeof i=="number"||typeof i=="bigint"||i.constructor==String?i=e.__k[s]=cn(null,i,null,null,
null):hn(i)?i=e.__k[s]=cn(K,{children:i},null,null,null):i.constructor===void 0&&i.__b>0?i=e.__k[s]=cn(i.type,i.props,i.key,i.ref?i.ref:null,i.__v):e.__k[s]=i,d=
s+f,i.__=e,i.__b=e.__b+1,c=null,(l=i.__i=Ss(i,t,d,m))!=-1&&(m--,(c=t[l])&&(c.__u|=2)),c==null||c.__v==null?(l==-1&&(o>u?f--:o<u&&f++),typeof i.type!="function"&&
(i.__u|=4)):l!=d&&(l==d-1?f--:l==d+1?f++:(l>d?f--:f++,i.__u|=4))):e.__k[s]=null;if(m)for(s=0;s<u;s++)(c=t[s])!=null&&(2&c.__u)==0&&(c.__e==r&&(r=Ce(c)),tr(c,c));
return r}function Xt(e,n,t){var r,o;if(typeof e.type=="function"){for(r=e.__k,o=0;r&&o<r.length;o++)r[o]&&(r[o].__=e,n=Xt(r[o],n,t));return n}e.__e!=n&&(n&&e.type&&
!n.parentNode&&(n=Ce(e)),n=t.insertBefore(e.__e,n||null));do n=n&&n.nextSibling;while(n!=null&&n.nodeType==8);return n}function Ss(e,n,t,r){var o,s,i,c=e.key,d=e.type,l=n[t],u=l!=null&&(2&l.__u)==0;if(l===null&&c==null||u&&c==l.key&&d==l.type)return t;if(r>(u?1:0)){for(o=t-1,s=t+
1;o>=0||s<n.length;)if((l=n[i=o>=0?o--:s++])!=null&&(2&l.__u)==0&&c==l.key&&d==l.type)return i}return-1}function $t(e,n,t){n[0]=="-"?e.setProperty(n,t??""):e[n]=
t==null?"":typeof t!="number"||ws.test(n)?t:t+"px"}function on(e,n,t,r,o){var s,i;e:if(n=="style")if(typeof t=="string")e.style.cssText=t;else{if(typeof r=="str\
ing"&&(e.style.cssText=r=""),r)for(n in r)t&&n in t||$t(e.style,n,"");if(t)for(n in t)r&&t[n]==r[n]||$t(e.style,n,t[n])}else if(n[0]=="o"&&n[1]=="n")s=n!=(n=n.replace(
Yt,"$1")),i=n.toLowerCase(),n=i in e||n=="onFocusOut"||n=="onFocusIn"?i.slice(2):n.slice(2),e.l||(e.l={}),e.l[n+s]=t,t?r?t[Be]=r[Be]:(t[Be]=Vn,e.addEventListener(
n,s?Wn:Gn,s)):e.removeEventListener(n,s?Wn:Gn,s);else{if(o=="http://www.w3.org/2000/svg")n=n.replace(/xlink(H|:h)/,"h").replace(/sName$/,"s");else if(n!="width"&&
n!="height"&&n!="href"&&n!="list"&&n!="form"&&n!="tabIndex"&&n!="download"&&n!="rowSpan"&&n!="colSpan"&&n!="role"&&n!="popover"&&n in e)try{e[n]=t??"";break e}catch{}
typeof t=="function"||(t==null||t===!1&&n[4]!="-"?e.removeAttribute(n):e.setAttribute(n,n=="popover"&&t==1?"":t))}}function Gt(e){return function(n){if(this.l){
var t=this.l[n.type+e];if(n[ln]==null)n[ln]=Vn++;else if(n[ln]<t[Be])return;return t($.event?$.event(n):n)}}}function Yn(e,n,t,r,o,s,i,c,d,l){var u,m,f,p,v,_,h,
b,k,y,z,M,O,w,E,S,C=n.type;if(n.constructor!==void 0)return null;128&t.__u&&(d=!!(32&t.__u),s=[c=n.__e=t.__e]),(u=$.__b)&&u(n);e:if(typeof C=="function"){m=i.length;
try{if(k=n.props,y=C.prototype&&C.prototype.render,z=(u=C.contextType)&&r[u.__c],M=u?z?z.props.value:u.__:r,t.__c?b=(f=n.__c=t.__c).__=f.__E:(y?n.__c=f=new C(k,
M):(n.__c=f=new un(k,M),f.constructor=C,f.render=Es),z&&z.sub(f),f.state||(f.state={}),f.__n=r,p=f.__d=!0,f.__h=[],f._sb=[]),y&&f.__s==null&&(f.__s=f.state),y&&
C.getDerivedStateFromProps!=null&&(f.__s==f.state&&(f.__s=he({},f.__s)),he(f.__s,C.getDerivedStateFromProps(k,f.__s))),v=f.props,_=f.state,f.__v=n,p)y&&C.getDerivedStateFromProps==
null&&f.componentWillMount!=null&&f.componentWillMount(),y&&f.componentDidMount!=null&&f.__h.push(f.componentDidMount);else{if(y&&C.getDerivedStateFromProps==null&&
k!==v&&f.componentWillReceiveProps!=null&&f.componentWillReceiveProps(k,M),n.__v==t.__v||!f.__e&&f.shouldComponentUpdate!=null&&f.shouldComponentUpdate(k,f.__s,
M)===!1){n.__v!=t.__v&&(f.props=k,f.state=f.__s,f.__d=!1),n.__e=t.__e,n.__k=t.__k,n.__k.some(function(j){j&&(j.__=n)}),dn.push.apply(f.__h,f._sb),f._sb=[],f.__h.
length&&i.push(f),c=Ce(t);break e}f.componentWillUpdate!=null&&f.componentWillUpdate(k,f.__s,M),y&&f.componentDidUpdate!=null&&f.__h.push(function(){f.componentDidUpdate(
v,_,h)})}if(f.context=M,f.props=k,f.__P=e,f.__e=!1,O=$.__r,w=0,y)f.state=f.__s,f.__d=!1,O&&O(n),u=f.render(f.props,f.state,f.context),dn.push.apply(f.__h,f._sb),
f._sb=[];else do f.__d=!1,O&&O(n),u=f.render(f.props,f.state,f.context),f.state=f.__s;while(f.__d&&++w<25);f.state=f.__s,f.getChildContext!=null&&(r=he(he({},r),
f.getChildContext())),y&&!p&&f.getSnapshotBeforeUpdate!=null&&(h=f.getSnapshotBeforeUpdate(v,_)),E=u!=null&&u.type===K&&u.key==null?nr(u.props.children):u,c=Jt(
e,hn(E)?E:[E],n,t,r,o,s,i,c,d,l),f.base=n.__e,n.__u&=-161,f.__h.length&&i.push(f),b&&(f.__E=f.__=null)}catch(j){if(i.length=m,n.__v=null,d||s!=null){if(j.then){
for(n.__u|=d?160:128;c&&c.nodeType==8&&c.nextSibling;)c=c.nextSibling;s!=null&&(s[s.indexOf(c)]=null),n.__e=c}else if(s!=null)for(S=s.length;S--;)Zn(s[S])}else n.
__e=t.__e;n.__k==null&&(n.__k=t.__k||[]),j.then||Kt(n),$.__e(j,n,t)}}else s==null&&n.__v==t.__v?(n.__k=t.__k,n.__e=t.__e):c=n.__e=Cs(t.__e,n,t,r,o,s,i,d,l);return(u=
$.diffed)&&u(n),128&n.__u?void 0:c}function Kt(e){e&&(e.__c&&(e.__c.__e=!0),e.__k&&e.__k.some(Kt))}function er(e,n,t){for(var r=0;r<t.length;r++)Qn(t[r],t[++r],
t[++r]);$.__c&&$.__c(n,e),e.some(function(o){try{e=o.__h,o.__h=[],e.some(function(s){s.call(o)})}catch(s){$.__e(s,o.__v)}})}function nr(e){return typeof e!="obj\
ect"||e==null||e.__b>0?e:hn(e)?e.map(nr):e.constructor!==void 0?null:he({},e)}function Cs(e,n,t,r,o,s,i,c,d){var l,u,m,f,p,v,_,h=t.props||pn,b=n.props,k=n.type;
if(k=="svg"?o="http://www.w3.org/2000/svg":k=="math"?o="http://www.w3.org/1998/Math/MathML":o||(o="http://www.w3.org/1999/xhtml"),s!=null){for(l=0;l<s.length;l++)
if((p=s[l])&&"setAttribute"in p==!!k&&(k?p.localName==k:p.nodeType==3)){e=p,s[l]=null;break}}if(e==null){if(k==null)return document.createTextNode(b);e=document.
createElementNS(o,k,b.is&&b),c&&($.__m&&$.__m(n,s),c=!1),s=null}if(k==null)h===b||c&&e.data==b||(e.data=b);else{if(s=k=="textarea"&&b.defaultValue!=null?null:s&&
mn.call(e.childNodes),!c&&s!=null)for(h={},l=0;l<e.attributes.length;l++)h[(p=e.attributes[l]).name]=p.value;for(l in h)p=h[l],l=="dangerouslySetInnerHTML"?m=p:
l=="children"||l in b||l=="value"&&"defaultValue"in b||l=="checked"&&"defaultChecked"in b||on(e,l,null,p,o);for(l in b)p=b[l],l=="children"?f=p:l=="dangerouslyS\
etInnerHTML"?u=p:l=="value"?v=p:l=="checked"?_=p:c&&typeof p!="function"||h[l]===p||on(e,l,p,h[l],o);if(u)c||m&&(u.__html==m.__html||u.__html==e.innerHTML)||(e.
innerHTML=u.__html),n.__k=[];else if(m&&(e.innerHTML=""),Jt(n.type=="template"?e.content:e,hn(f)?f:[f],n,t,r,k=="foreignObject"?"http://www.w3.org/1999/xhtml":o,
s,i,s?s[0]:t.__k&&Ce(t,0),c,d),s!=null)for(l=s.length;l--;)Zn(s[l]);c&&k!="textarea"||(l="value",k=="progress"&&v==null?e.removeAttribute("value"):v!=null&&(v!==
e[l]||k=="progress"&&!v||k=="option"&&v!=h[l])&&on(e,l,v,h[l],o),l="checked",_!=null&&_!=e[l]&&on(e,l,_,h[l],o))}return e}function Qn(e,n,t){try{if(typeof e=="f\
unction"){var r=typeof e.__u=="function";r&&e.__u(),r&&n==null||(e.__u=e(n))}else e.current=n}catch(o){$.__e(o,t)}}function tr(e,n,t){var r,o;if($.unmount&&$.unmount(
e),(r=e.ref)&&(r.current&&r.current!=e.__e||Qn(r,null,n)),(r=e.__c)!=null){if(r.componentWillUnmount)try{r.componentWillUnmount()}catch(s){$.__e(s,n)}r.base=r.__P=
r.__n=null}if(r=e.__k)for(o=0;o<r.length;o++)r[o]&&tr(r[o],n,t||typeof e.type!="function");t||Zn(e.__e),e.__c=e.__=e.__e=void 0}function Es(e,n,t){return this.constructor(
e,t)}function vn(e,n,t){var r,o,s,i;n==document&&(n=document.documentElement),$.__&&$.__(e,n),o=(r=typeof t=="function")?null:t&&t.__k||n.__k,s=[],i=[],Yn(n,e=(!r&&
t||n).__k=a(K,null,[e]),o||pn,pn,n.namespaceURI,!r&&t?[t]:o?null:n.firstChild?mn.call(n.childNodes):null,s,!r&&t?t:o?o.__e:n.firstChild,r,i),er(s,e,i),e.props.children=
null}mn=dn.slice,$={__e:function(e,n,t,r){for(var o,s,i;n=n.__;)if((o=n.__c)&&!o.__)try{if((s=o.constructor)&&s.getDerivedStateFromError!=null&&(o.setState(s.getDerivedStateFromError(
e)),i=o.__d),o.componentDidCatch!=null&&(o.componentDidCatch(e,r||{}),i=o.__d),i)return o.__E=o}catch(c){e=c}throw e}},Wt=0,_s=function(e){return e!=null&&e.constructor===
void 0},un.prototype.setState=function(e,n){var t;t=this.__s!=null&&this.__s!=this.state?this.__s:this.__s=he({},this.state),typeof e=="function"&&(e=e(he({},t),
this.props)),e&&he(t,e),e!=null&&this.__v&&(n&&this._sb.push(n),Ut(this))},un.prototype.forceUpdate=function(e){this.__v&&(this.__e=!0,e&&this.__h.push(e),Ut(this))},
un.prototype.render=K,ke=[],Vt=typeof Promise=="function"?Promise.prototype.then.bind(Promise.resolve()):setTimeout,Zt=function(e,n){return e.__v.__b-n.__v.__b},
fn.__r=0,$n=Math.random().toString(8),ln="__d"+$n,Be="__a"+$n,Yt=/(PointerCapture)$|Capture$/i,Vn=0,Gn=Gt(!1),Wn=Gt(!0),bs=0;var Ne,Y,Jn,rr,Fe=0,pr=[],J=$,ar=J.__b,sr=J.__r,or=J.diffed,ir=J.__c,lr=J.unmount,cr=J.__;function Kn(e,n){J.__h&&J.__h(Y,e,Fe||n),Fe=0;var t=Y.__H||(Y.__H={__:[],
__h:[]});return e>=t.__.length&&t.__.push({}),t.__[e]}function R(e){return Fe=1,Ms(mr,e)}function Ms(e,n,t){var r=Kn(Ne++,2);if(r.t=e,!r.__c&&(r.__=[t?t(n):mr(void 0,
n),function(c){var d=r.__N?r.__N[0]:r.__[0],l=r.t(d,c);d!==l&&(r.__N=[l,r.__[1]],r.__c.setState({}))}],r.__c=Y,!Y.__f)){var o=function(c,d,l){if(!r.__c.__H)return!0;
var u=!1,m=r.__c.props!==c;if(r.__c.__H.__.some(function(p){if(p.__N){u=!0;var v=p.__[0];p.__=p.__N,p.__N=void 0,v!==p.__[0]&&(m=!0)}}),s){var f=s.call(this,c,d,
l);return u?f||m:f}return!u||m};Y.__f=!0;var s=Y.shouldComponentUpdate,i=Y.componentWillUpdate;Y.componentWillUpdate=function(c,d,l){if(this.__e){var u=s;s=void 0,
o(c,d,l),s=u}i&&i.call(this,c,d,l)},Y.shouldComponentUpdate=o}return r.__N||r.__}function ie(e,n){var t=Kn(Ne++,3);!J.__s&&fr(t.__H,n)&&(t.__=e,t.u=n,Y.__H.__h.
push(t))}function me(e){return Fe=5,X(function(){return{current:e}},[])}function X(e,n){var t=Kn(Ne++,7);return fr(t.__H,n)&&(t.__=e(),t.__H=n,t.__h=e),t.__}function dr(e,n){return Fe=8,X(function(){return e},n)}function Os(){for(var e;e=pr.shift();){var n=e.__H;if(e.__P&&n)try{n.__h.some(gn),n.__h.some(Xn),n.__h=[]}catch(t){n.__h=[],J.__e(t,e.__v)}}}J.__b=function(e){Y=
null,ar&&ar(e)},J.__=function(e,n){e&&n.__k&&n.__k.__m&&(e.__m=n.__k.__m),cr&&cr(e,n)},J.__r=function(e){sr&&sr(e),Ne=0;var n=(Y=e.__c).__H;n&&(Jn===Y?(n.__h=[],
Y.__h=[],n.__.some(function(t){t.__N&&(t.__=t.__N),t.u=t.__N=void 0})):(n.__h.some(gn),n.__h.some(Xn),n.__h=[],Ne=0)),Jn=Y},J.diffed=function(e){or&&or(e);var n=e.
__c;n&&n.__H&&(n.__H.__h.length&&(pr.push(n)!==1&&rr===J.requestAnimationFrame||((rr=J.requestAnimationFrame)||As)(Os)),n.__H.__.some(function(t){t.u&&(t.__H=t.
u,t.u=void 0)})),Jn=Y=null},J.__c=function(e,n){n.some(function(t){try{t.__h.some(gn),t.__h=t.__h.filter(function(r){return!r.__||Xn(r)})}catch(r){n.some(function(o){
o.__h&&(o.__h=[])}),n=[],J.__e(r,t.__v)}}),ir&&ir(e,n)},J.unmount=function(e){lr&&lr(e);var n,t=e.__c;t&&t.__H&&(t.__H.__.some(function(r){try{gn(r)}catch(o){n=
o}}),t.__H=void 0,n&&J.__e(n,t.__v))};var ur=typeof requestAnimationFrame=="function";function As(e){var n,t=function(){clearTimeout(r),ur&&cancelAnimationFrame(
n),setTimeout(e)},r=setTimeout(t,35);ur&&(n=requestAnimationFrame(t))}function gn(e){var n=Y,t=e.__c;typeof t=="function"&&(e.__c=void 0,t()),Y=n}function Xn(e){
var n=Y;e.__c=e.__(),Y=n}function fr(e,n){return!e||e.length!==n.length||n.some(function(t,r){return t!==e[r]})}function mr(e,n){return typeof n=="function"?n(e):
n}var it={};ys(it,{buildInputPack:()=>Zr,buildProgramJson:()=>$r,buildStartRunPayload:()=>Bs,generateCommon:()=>Tr,generateCurriculum:()=>Lr,generateLearn:()=>zr,
generatePdd:()=>rt,generateSummary:()=>Ur,pgArr:()=>x,pgAsDoc:()=>Ge,pgBraceWords:()=>Vr,pgByOrder:()=>U,pgCell:()=>_r,pgCriteriaTable:()=>Mr,pgDocLib:()=>at,pgDocValue:()=>Dr,
pgEffectiveBlocks:()=>ve,pgFamilyOf:()=>Rs,pgFill:()=>ge,pgFinish:()=>Le,pgFirstSentence:()=>js,pgFirstVariant:()=>Fr,pgFocus:()=>Br,pgFormatValue:()=>Ue,pgFrameStruck:()=>br,
pgIndex:()=>De,pgInline:()=>qs,pgIsBuilderMade:()=>Ie,pgIsCatalogue:()=>_n,pgIsImportedOriginal:()=>Ve,pgIsQuoteStart:()=>nt,pgIsRunIn:()=>yn,pgIsTitleLine:()=>xe,
pgItem:()=>He,pgJson:()=>L,pgKeyed:()=>ue,pgLeadLabel:()=>qe,pgLibrary:()=>ot,pgLowerFirst:()=>Ir,pgMarkdownBlocks:()=>Hs,pgModuleRefs:()=>xr,pgPlainWords:()=>zs,
pgProgram:()=>Me,pgProgramLessons:()=>qr,pgProgramScripts:()=>tt,pgProgramView:()=>$e,pgQuoteCount:()=>wr,pgReadable:()=>kr,pgRenderSegment:()=>Ar,pgResolve:()=>Se,
pgRolesRow:()=>Hr,pgRuleApplies:()=>Nr,pgSegments:()=>Or,pgSettingsTable:()=>Er,pgSharedRange:()=>Sr,pgSourceFiles:()=>Gr,pgTable:()=>Ee,pgText:()=>pe,pgTidyValueText:()=>jr,
pgTokens:()=>Cr,pgUndecided:()=>st,pgUnlineage:()=>Rr,pgUsedModules:()=>Pr,pgValueText:()=>We,pgVariantAdds:()=>Wr,planProgramCopy:()=>Fs});var gr="No {{short}}\
 value in the library. ACE: flag it; do not fill it in.",yr="To decide";function x(e){return Array.isArray(e)?e:[]}function U(e,n){return(Number(e.order)||0)-(Number(
n.order)||0)}function L(e,n){if(e==null||e==="")return n;if(typeof e=="string")try{return JSON.parse(e)}catch{return n}return e}function _r(e){return String(e??
"").replace(/\\/g,"\\\\").replace(/\|/g,"\\|").replace(/\n+/g," ")}function Ee(e){if(!e.length)return"";for(var n=e.reduce(function(i,c){return Math.max(i,c.length)},
0),t=function(i){for(var c=i.slice();c.length<n;)c.push("");return c},r=function(i){return"| "+t(i).map(_r).join(" | ")+" |"},o=[r(e[0]),"|"+t(e[0]).map(function(){
return" --- "}).join("|")+"|"],s=1;s<e.length;s++)o.push(r(e[s]));return o.join(`
`)}function ge(e,n){return String(e??"").replace(/\{\{([a-z_]+)\}\}/g,function(t,r){return Object.prototype.hasOwnProperty.call(n,r)?String(n[r]):t})}function br(e){
return String(e).replace(/(\[Removed: )?~~([^~\n]+?)~~(\])?/g,function(n,t,r,o){return t&&o?n:"[Removed: ~~"+r+"~~]"})}var hr=["What it does.","Who and when.","\
Records.","Gates.","Payment and verification.","Settings.","Shared sections included.","Form content.","Off-platform.","Learn.","Indicators.","Open questions.",
"Curriculum.","Setup (off-platform, before launch).","Settings it reads.","Practice question.","Read aloud:","Steps:","Goal:","Key messages:","Option:","ID:","P\
rogram:","Status:","Read first:","Delivery:","Feedback:","Assessment bank.","Review note:"],Ps=/^(Key messages|Discussion questions|Notes for the coach|Steps( \([^)]*\))?)$/,
Ts=["Key","Used in","Programs","Read by","Status","Asked by","Shown when"];function He(e,n){return e+String(n).replace(/\n/g,`
   `)}function qe(e){for(var n=0;n<hr.length;n++){var t=hr[n];if(e===t||e.indexOf(t+" ")===0)return t}return""}function xe(e){var n=String(e).replace(/^([A-Z][a-z]+( [a-z]+){0,3}) \((?!right\))[^()]*\)$/,
"$1");return n.length<=70&&/^[A-Z]/.test(n)&&!/[.:;,!?"”)\]*]$/.test(n)&&!/[@·|\n]/.test(n)&&n.split(/\s+/).length<=9}function yn(e){return!!qe(e)||/^[A-Z][a-z]+( [a-zA-Z-]+){0,3}( \([^)]{0,60}\))?\. /.
test(e)}function nt(e){return/^["“]/.test(e)}function wr(e){return(String(e).match(/["“”]/g)||[]).length}function kr(e){var n=String(e).replace(/\n+$/,"").
split(`

`),t=function(S){return/^#{1,6} /.test(S)?"heading":/^\|/.test(S)?"table":/^(- |\d+\. |> )/.test(S)?"list":"para"},r={},o={};n.forEach(function(S){var C=S.match(
/^(#{1,6}) /);C&&(o[C[1].length]=!0)}),n.forEach(function(S,C){var j=(n[C+1]||"").match(/^(#{3,6}) /);j&&t(S)==="para"&&xe(S)&&!o[j[1].length-1]&&(r[C]=j[1].length-
1)});var s=0;n.forEach(function(S,C){var j=S.match(/^(#{2,6}) /),A=r[C]||(j?j[1].length:0);A&&(!s||A<s)&&(s=A)});for(var i=[],c=1,d=function(S){var C=qe(S);if(!C)
return S;var j=S.slice(C.length);return C==="ID:"&&(j=j.replace(/^ (\S+)/," `$1`")),"**"+C+"**"+j},l=0;l<n.length;){var u=n[l],m=t(u),f=n[l+1];if(m==="heading"){
c=u.match(/^#+/)[0].length,i.push(u),l++;continue}if(m!=="para"){i.push(u),l++;continue}if(r[l]){i.push(new Array(r[l]+1).join("#")+" "+u),l++;continue}if(f!=null&&
t(f)!=="heading"&&!qe(u)&&xe(u)&&!(t(f)==="para"&&xe(f))&&!(l&&t(n[l-1])==="para"&&xe(n[l-1]))){if(i.push(new Array(Math.min(c===1?s||2:c+1,6)+1).join("#")+" "+
u),l++,Ps.test(u)){for(var p=[];l<n.length&&t(n[l])==="para"&&!xe(n[l]);)p.push(n[l++]);p.length&&i.push(p.map(function(S,C){return He(/^Steps/.test(u)?C+1+". ":
"- ",S)}).join(`
`))}continue}if(/^Screen \d+\. /.test(u)){i.push(u.replace(/^(Screen \d+\. [^.!?]{1,60}[.!?])( |$)/,"**$1**$2")),l++;continue}if(/^Key: /.test(u)){var v=u.split(
new RegExp("\\. (?=(?:"+Ts.join("|")+"): )"));if(v.length>1){i.push(v.map(function(S,C){var j=C<v.length-1?S+".":S;return"- "+j.replace(/^([^:]+):/,"**$1:**")}).
join(`
`)),l++;continue}}var _=u.match(/^([^\n]*?:) - (.+)$/);if(_){var p=_[2].split(/ - (?=[A-Z])/);if(p.length>1){i.push(_[1]),i.push(p.map(function(C){return He("- ",
C)}).join(`
`)),l++;continue}}var h=qe(u);if(i.push(d(u)),l++,h==="Practice question."||h==="Assessment bank."){for(;l<n.length&&t(n[l])==="para"&&!yn(n[l])&&!/^Feedback: /.
test(n[l]);){if(/\?$/.test(n[l])&&h==="Assessment bank."){i.push(n[l++]);continue}for(var b=[];l<n.length&&t(n[l])==="para"&&!yn(n[l])&&!/^Feedback: /.test(n[l])&&
!/\?$/.test(n[l]);)b.push(n[l++]);if(!b.length)break;i.push(b.map(function(S){return He("- ",S)}).join(`
`))}continue}var k=/:$/.test(u)||h==="Form content."||h==="Open questions.";if(!(!k||l>=n.length||t(n[l])!=="para")){if(nt(n[l])){for(var y=[],z=!1;l<n.length&&
t(n[l])==="para"&&(z||nt(n[l]));)wr(n[l])%2&&(z=!z),y.push("> "+n[l]),l++;i.push(y.join(`
>
`));continue}for(var M=/\bIn (this|the) order\b|^Steps:$/i.test(u),O=!h&&/:$/.test(u),w=[];l<n.length&&t(n[l])==="para";){var E=n[l];if(h==="Open questions."){if(xe(
E)&&w.length)break}else if(O){if(!/^[A-Z][^:.\n]{0,50}: /.test(E))break}else if(yn(E)||xe(E)&&n[l+1]!=null)break;w.push(E),l++}if(O&&w.length<2){l-=w.length;continue}
w.length&&i.push(w.map(function(S,C){return He(M?C+1+". ":"- ",O?S.replace(/^([^:]+):/,"**$1:**"):S)}).join(`
`))}}return i.join(`

`)+`
`}function zs(e){return String(e).split(`
`).map(function(n){return n.replace(/^#{1,6} /,"").replace(/^>\s?/,"").replace(/^\s*(?:- |\d+\. )/,"")}).join(" ").replace(/\*\*/g,"").replace(/`/g,"").replace(
/(^|\s)- /g," ").replace(/[;.](?=\s|$)/g,"").replace(/\s+/g," ").trim()}function Le(e,n,t){var r=br(e);return Ie(n)?kr(xr(r,t)):r}function xr(e,n){var t=String(
e);return x(n).forEach(function(r){t=t.replace(new RegExp("\\("+r[0]+"(?= module\\)|[,):])","g"),"("+r[1]).replace(new RegExp("\\| "+r[0]+"(?=: )","g"),"| "+r[1])}),
t}function Sr(e,n){var t=x(n).map(function(s){return Number(String(s.code||"").replace(/^H/,""))}).filter(function(s){return s>0});if(!t.length)return e;var r=Math.
min.apply(null,t),o=Math.max.apply(null,t);return String(e).replace(/shared sections H(\d+) to H(\d+)/g,function(s,i,c){return Number(i)===r&&Number(c)===o?s:"s\
hared sections H"+r+" to H"+o})}function Cr(e){return{program:e.name||"",display_name:e.display_name||e.name||"",short:e.short_name||e.name||"",version:e.version||
"",generated:e.generated||"",replaces:e.replaces||"",prior_version:e.prior_version||"",prior_apps:e.prior_apps||"",coach:e.coach_display_name||"Coach",group:e.group_display_name||
"",curriculum_title:e.curriculum_title||""}}function De(e){var n={lib:e};return n.programs={},x(e.programs).forEach(function(t){n.programs[t.key]=t}),n.modules=
x(e.modules).slice().sort(U),n.options={},x(e.options).forEach(function(t){n.options[t.option_id]=t}),n.optionsByModule={},x(e.options).slice().sort(U).forEach(
function(t){(n.optionsByModule[t.module]=n.optionsByModule[t.module]||[]).push(t)}),n.settingDefs={},x(e.setting_defs).forEach(function(t){var r=t.option+"#"+(t.
form||0);(n.settingDefs[r]=n.settingDefs[r]||[]).push(t)}),Object.keys(n.settingDefs).forEach(function(t){n.settingDefs[t].sort(U)}),n.libTexts={},x(e.library_texts).
forEach(function(t){n.libTexts[t.key]=t.text}),n.lessons={},x(e.lessons).forEach(function(t){n.lessons[t.lesson_id+(t.program?"@"+t.program:"")]=t}),n.scripts=x(
e.scripts),n}function $e(e,n){var t=e.lib,r=e.programs[n];if(!r)throw new Error('No program "'+n+'" in the library.');var o=function(i){return x(i).filter(function(c){
return c.program===n})},s={program:r,tokens:Cr(r)};return s.choices={},o(t.program_choices).forEach(function(i){s.choices[i.module]=i}),s.settings={},o(t.program_settings).
forEach(function(i){s.settings[i.setting]=i.value}),s.texts={},o(t.program_texts).forEach(function(i){s.texts[i.key]=i.text}),s.criteria=o(t.criteria).sort(function(i,c){
return i.number-c.number}),s.uses=o(t.script_uses).sort(U),s.lessons=o(t.program_lessons).sort(U),s.sessions=o(t.sessions).sort(U),s.specifics=o(t.specifics).sort(
U),s}function pe(e,n,t){return Object.prototype.hasOwnProperty.call(n.texts,t)?ge(n.texts[t],n.tokens):ge(e.libTexts[t]||"",n.tokens)}function Er(e,n,t,r){var o=e.
settingDefs[t+"#"+r]||[],s=[["Setting","Allowed values",n.tokens.short+" value"]];return o.forEach(function(i){var c=Object.prototype.hasOwnProperty.call(n.settings,
i.key)?n.settings[i.key]:Ie(n.program)?yr:ge(gr,n.tokens);s.push([i.name,i.allowed_values,c])}),Ee(s)}function Mr(e){var n=[["#","Criterion","Question read to h\
er","Evidence used instead, where it exists"]];return e.criteria.forEach(function(t){n.push([String(t.number),t.criterion,t.question,t.evidence])}),Ee(n)}function Or(e,n){
var t=n.texts["option:"+e.option_id+":__segments"],r=L(t,null)||L(e.segments,[]);return r.map(function(o){var s="option:"+e.option_id+":"+o.key;return Object.prototype.
hasOwnProperty.call(n.texts,s)?{key:o.key,label:o.label,text:n.texts[s]}:o})}function Ar(e,n,t,r){return ge(r,n.tokens).replace(/\{\{settings:(\d+)\}\}/g,function(o,s){
return Er(e,n,t.option_id,Number(s))})}function Pr(e,n){return e.modules.map(function(t){var r=n.choices[t.code],o=r&&r.option?e.options[r.option]:null;return{module:t,
choice:r||null,option:o}})}function tt(e,n){for(var t=L(n.texts["scripts.order"],[]),r=[],o=n.program;o&&r.indexOf(o.key)<0;o=e.programs[o.copied_from||""])r.push(
o.key);return x(n.program.__wording).forEach(function(s){r.indexOf(s)<0&&r.push(s)}),t.map(function(s){for(var i=function(l){return e.scripts.filter(function(u){
return u.key===s&&(u.program||"")===l})[0]},c=i(n.program.key)||i(""),d=1;!c&&d<r.length;d++)c=i(r[d]);return c||null}).filter(Boolean)}function rt(e,n){e=Ge(e,
n);var t=De(e),r=$e(t,n),o=r.tokens,s=[],i=function(p){p!=null&&String(p).trim()!==""&&s.push(String(p).trim())};s.push("# "+pe(t,r,"pdd.title"));for(var c=1;c<=
5;c++)i(Sr(pe(t,r,"pdd.header."+c),e.shared_sections));s.push("## 1. Instructions to ACE");var d=pe(t,r,"pdd.instructions");Ie(r.program)&&(d=d.split('"'+ge(gr,
o)+'"').join('"'+yr+'"')),i(d),s.push("## 2. Scripts Dimagi writes (S12): status"),i(pe(t,r,"pdd.scripts.intro"));var l=[["Script or text","Used in","Status"]];
r.uses.forEach(function(p){l.push([p.label,p.used_in,p.status])}),s.push(Ee(l)),s.push("### 2.1 Script text"),i(pe(t,r,"pdd.scripts.text_intro")),tt(t,r).forEach(
function(p,v){s.push("#### 2.1."+(v+1)+" "+p.heading);var _=p.program&&x(r.program.__wording).indexOf(p.program)>=0?Rr(p.text):p.text;i(ge(_,o).replace(/\{\{criteria\}\}/g,
Mr(r)))}),s.push("## 3. Modules");var u=Pr(t,r),m=[];u.forEach(function(p){x(t.optionsByModule[p.module.code]).forEach(function(v){(!p.option||p.option.option_id!==
v.option_id)&&m.push(v.not_used_label||v.name)})}),i(pe(t,r,"pdd.modules.intro")+(m.length?" Options not used: "+m.join(", ")+".":"")),l=[["Module","Option ID"]],
u.forEach(function(p){l.push([p.module.name,p.option?p.choice.table_label||p.option.option_id:"Not used"])}),s.push(Ee(l));var f=0;return u.forEach(function(p){
if(p.option){f+=1;var v=p.option;s.push("### 3."+f+" "+p.module.name);var _=p.choice.intro!=null&&p.choice.intro!==""?p.choice.intro:p.module.intro;i(ge(_,o)),s.
push("Option: "+v.name),s.push("ID: "+v.option_id+(v.id_note?" "+v.id_note:"")),Or(v,r).forEach(function(h){i(Ar(t,r,v,h.text))})}}),s.push("## 4. Learn"),i(pe(
t,r,"pdd.learn.intro")),[["coach",pe(t,r,"pdd.learn.coach_heading")],["enum","Enumerator lessons, in order"]].forEach(function(p,v){s.push("### 4."+(v+1)+" "+p[1]);
var _=[["#","Lesson","Included because the program uses",o.prior_version?"Source in the "+o.prior_version+" build":"Lesson ID"]];r.lessons.filter(function(h){return h.
role===p[0]}).forEach(function(h,b){_.push([String(b+1),h.title,h.included_because,o.prior_version?h.source:h.lesson])}),s.push(Ee(_))}),o.prior_version&&(s.push(
"### 4.3 What changes from the "+o.prior_version+" build"),i(pe(t,r,"pdd.learn.changes"))),s.push("## 5. "+o.short+" specifics and placeholders"),l=[["Item","Va\
lue"]],r.specifics.forEach(function(p){var v=ge(p.value,o);l.push([p.item,String(p.value).indexOf("{{")>=0&&!v.trim()?"Not set":v])}),s.push(Ee(l)),Le(s.join(`

`)+`
`,r.program,e.module_renames)}function Tr(e,n){e=Ge(e,n);var t=De(e),r=n&&t.programs[n]?$e(t,n):{texts:{},tokens:{}},o=function(c){return pe(t,r,c)},s=[],i=function(c){
c!=null&&String(c).trim()!==""&&s.push(String(c).trim())};return s.push("# "+(o("common.title")||"PovGrad common build document")),i(o("common.front")),s.push("\
## 1. Platform facts"),i(o("common.platform_facts")),s.push("## 2. Standards"),i(o("common.standards_intro")),x(e.standards).slice().sort(U).forEach(function(c){
s.push("### "+c.code+". "+c.title),i(c.text)}),s.push("## 3. Shared sections"),i(o("common.shared_intro")),x(e.shared_sections).slice().sort(U).forEach(function(c){
s.push("### "+c.code+". "+c.title),i(c.text)}),Le(s.join(`

`)+`
`,r.program,e.module_renames)}function zr(e,n){e=Ge(e,n);var t=De(e),r=[],o=function(s){s!=null&&String(s).trim()!==""&&r.push(String(s).trim())};return r.push(
"# "+(t.libTexts["learn.title"]||"PovGrad Learn lesson text")),o(t.libTexts["learn.front"]),x(e.lessons).slice().sort(U).forEach(function(s){o(s.preface),r.push(
"### "+s.title),o(s.lesson_id+" · "+(s.role_label||(s.role==="enum"?"Enumerator":"Coach"))+" · "+s.tags),o(s.text)}),o(t.libTexts["learn.back"]),Le(r.join(`

`)+`
`,n?t.programs[n]:null,e.module_renames)}function Lr(e,n){e=Ge(e,n);var t=De(e),r=$e(t,n),o=["# "+(r.program.curriculum_title||r.program.name+" curriculum")];return r.
sessions.forEach(function(s){s.kind!=="front"&&o.push("### "+s.title),s.text&&s.text.trim()&&o.push(s.text.trim())}),Le(o.join(`

`)+`
`,r.program,e.module_renames)}function _n(e){return!!(e&&Array.isArray(e.components))}function Ge(e,n){return _n(e)?at(Se(e,n),n):e}function ue(e){var n={};return x(
e).forEach(function(t){n[t.key]=t}),n}function ve(e,n,t){var r=t?x(e.programs).filter(function(d){return d.key===t})[0]:null,o=r?L(r.block_revisions,{}):{},s=ue(
e.blocks),i=x(e.blocks).filter(function(d){return d.type===n&&!d.revision_of}),c=i.map(function(d){return o[d.key]&&s[o[d.key]]?s[o[d.key]]:d});return Object.keys(
o).forEach(function(d){var l=s[o[d]];l&&l.type===n&&!s[d]&&c.push(l)}),c.slice().sort(U)}function Ue(e,n){if(n==null||n==="")return"";var t=e||{},r=x(L(t.options,
[])),o=function(s){var i=r.filter(function(c){return c.value===s})[0];return i?i.label:String(s)};return t.kind==="yes_no"?o(n===!0||n==="true"||n==="on"||n==="\
yes"):t.kind==="single_select"?o(n):t.kind==="multi_select"?x(n).map(o).join("; "):t.kind==="number"&&n&&typeof n=="object"?n.min!=null&&n.max!=null?n.min+" to "+
n.max:n.max!=null?"up to "+n.max:"at least "+n.min:t.kind==="money"&&n&&typeof n=="object"?(n.currency==="NGN"?"₦":n.currency?n.currency+" ":"")+Number(n.amount).
toLocaleString("en-US"):String(n)+(t.kind==="number"&&t.unit?" "+t.unit:"")}function We(e,n,t){if(!n)return"";var r=n.text!=null&&n.text!==""?String(n.text):Ue(
e,n.value);return!t||Ve(t)?r:(e&&r===Ue(e,n.value)&&(r=Dr(e,n.value)),jr(r))}function Dr(e,n){var t=e||{};return["single_select","multi_select","yes_no"].indexOf(
t.kind)<0?Ue(e,n):Ue(e,n).split("; ").map(Ir).join("; ")}function Ir(e){return e=String(e),/^[A-Z][a-z]/.test(e)?e.charAt(0).toLowerCase()+e.slice(1):e}function Ie(e){
return!!e&&!Ve(e)&&!e.replaces}function Ve(e){return!!e&&!e.based_on&&!e.copied_from&&(e.status==="published"||e.published===!0)}function jr(e){var n=String(e||
"").trim().replace(/\s*[;,]+$/,""),t=n.match(/^placeholder\s+until\s+(.+?)\s+(?:is|are)\s+known\.?$/i);return t?"To set before launch: "+t[1]:n}var vr=/placeholder|to be set|set before launch/i,
Ls="community-entry.walk#0/focus";function Rr(e){return String(e??"").replace(/\*\*(Changed|Added|Removed) since v0\.\d+ \[/g,"**$1 in Sophie's 10 Dec changes, \
not yet confirmed by her [")}function Br(e,n){var t=x(e.program_components).filter(function(o){return o.program===n&&o.component==="community-entry"})[0],r=t?L(
t.values,{})[Ls]:null;return r&&r.value?String(r.value):"farming"}function Nr(e,n,t){if(e.focus&&e.focus!==n)return!1;var r=x(L(e.when,[]));return r.length?e.match===
"all"?r.every(function(o){return t[o]}):r.some(function(o){return t[o]}):!0}function Fr(e,n){var t=x(e.variants).filter(function(r){return r.component===n}).sort(
U)[0];return t?t.key:""}var Ds="Before building, compare this document with the {{replaces}} build ({{prior_apps}}). List, before any build work: (a) anything t\
his document leaves unspecified; (b) anything that conflicts within this document, with the common build document, or with the {{prior_version}} build; (c) for \
each form, the shared sections you will include and the settings you will apply; (d) the Learn lessons for each role.",Is="Before any build work, list: (a) anyt\
hing this document leaves unspecified; (b) anything that conflicts within this document or with the common build document; (c) for each form, the shared section\
s you will include and the settings you will apply; (d) the Learn lessons for each role.";function Se(e,n){if(!_n(e)||!n||e.__resolvedFor===n)return e;var t=x(e.
programs).filter(function(g){return g.key===n})[0];if(!t)return e;var r={};Object.keys(e).forEach(function(g){r[g]=e[g]}),Object.defineProperty(r,"__resolvedFor",
{value:n,enumerable:!1});var o=function(g){return g.program===n},s=x(e.components),i={};x(e.program_components).filter(o).forEach(function(g){i[g.component]=!0});
var c=s.filter(function(g){return!i[g.key]}).map(function(g){return{program:n,component:g.key,enabled:!!g.required,variant:Fr(e,g.key),values:{},table_label:"",
intro:"",note:""}});c.length&&(r.program_components=x(e.program_components).concat(c));var d=x(e.library_rules);if(Ve(t)||!d.length)return r;var l=Br(r,n),u=x(r.
program_components).filter(o),m={};u.forEach(function(g){g.enabled&&g.variant&&(m[g.variant]=!0)});var f=d.filter(function(g){return Nr(g,l,m)}),p=function(g){return f.
filter(function(I){return I.kind===g}).sort(U)},v=function(g){return x(e[g]).some(o)},_=Object.assign({},t),h=d.filter(function(g){return g.kind==="curriculum"}),
b=p("curriculum")[0];if(!_.curriculum&&b&&(_.curriculum=b.target),_.curriculum&&!_.curriculum_title){var k=h.filter(function(g){return g.target===_.curriculum})[0];
k&&(_.curriculum_title=k.label)}var y=Object.assign({},L(t.block_revisions,{}));p("block").forEach(function(g){y[g.target]||(y[g.target]=g.text)}),_.block_revisions=
y;var z=p("family")[0],M=z?x(L(z.extra,{}).programs):[];Object.defineProperty(_,"__wording",{value:M,enumerable:!1}),r.programs=x(e.programs).map(function(g){return g.
key===n?_:g});var O=s.filter(function(g){return g.code}).sort(function(g,I){return g.library_order-I.library_order}).filter(function(g){return u.some(function(I){
return I.component===g.key&&I.enabled&&I.variant})}),w={};O.forEach(function(g,I){w[g.key]="3."+(I+1)});var E=function(g){return String(g??"").replace(/\{\{sec:([a-z-]+)\}\}/g,
function(I,q){return w[q]||"\0"}).replace(/\u0000[^;,]*([;,]\s*)?/g,"").replace(/[;,]\s*$/,"").trim()};if(r.program_components=x(r.program_components).map(function(g){
if(!o(g)||!g.enabled||!g.variant)return g;var I=g.intro||(p("intro").filter(function(V){return V.target===g.variant})[0]||{}).text||"",q=g.table_label||(p("tabl\
e_label").filter(function(V){return V.target===g.variant})[0]||{}).text||"";return I===(g.intro||"")&&q===(g.table_label||"")?g:Object.assign({},g,{intro:I,table_label:q})}),
!v("program_lessons")){var S=[];["coach","enum"].forEach(function(g){p("lesson").filter(function(I){return I.role===g}).forEach(function(I,q){S.push({program:n,
role:g,order:q+1,title:I.label,lesson:I.target,included_because:I.text,source:""})})}),r.program_lessons=x(e.program_lessons).concat(S)}var C=p("script_use");v(
"script_uses")||(r.script_uses=x(e.script_uses).concat(C.map(function(g,I){var q=L(g.extra,{});return{program:n,order:I+1,label:g.label,used_in:E(q.used_in),status:E(
g.text),script:g.target||""}}))),v("criteria")||(r.criteria=x(e.criteria).concat(p("criterion").map(function(g,I){var q=L(g.extra,{});return{program:n,number:I+
1,criterion:g.label,question:g.text,evidence:q.evidence||"",required:!!q.required,alone_only:!!q.alone_only}}))),v("specifics")||(r.specifics=x(e.specifics).concat(
p("specific").map(function(g,I){return{program:n,order:I+1,item:g.label,value:g.text}})));var j={};x(e.program_overrides).filter(o).forEach(function(g){j[g.key]=
!0});var A=[],P=function(g,I){!j[g]&&I!=null&&(A.push({program:n,key:g,text:I,source:"library rule"}),j[g]=!0)};p("wording").forEach(function(g){var I=g.text;g.
target==="pdd.instructions"&&(I=I.replace("{{compare}}",_.replaces?Ds:Is)),g.target==="common.platform_facts"&&(I=Hr(I,_)),P(g.target,I)}),_.replaces||P("pdd.he\
ader.1","Program: {{display_name}}. Version: {{version}}"+(_.generated?", generated {{generated}}":"")+", from the PovGrad option spec library v2.");var D=x(r.script_uses).
filter(o).sort(U),F=D.filter(function(g){return!g.script&&/^(placeholder|outlines|curriculum doc|in the curriculum doc)/i.test(String(g.status))}).map(function(g){
var I=String(g.label).replace(/\s*\([^)]*\)\s*$/,"");return I.charAt(0).toLowerCase()+I.slice(1)});P("pdd.header.3","Status: ready for ACE's first pass, with pl\
aceholders. Every S12 script is drafted (section 2.1). "+(F.length?"Still outstanding: "+F.join("; ")+"; each is marked where it is used. ":"")+"Placeholder val\
ues are flagged in each module and in section 5."),P("pdd.header.5","Companion documents (generated from the library; do not edit them):"+(_.curriculum_title&&_.
curriculum!=="none"?" - Curriculum: {{curriculum_title}}.":"")+" - Learn lesson text: PovGrad Learn lesson text");var B=String(_.coach_display_name||"Coach"),N=x(
e.doc_texts).filter(function(g){return g.key==="pdd.learn.intro"})[0];if(N&&B.toLowerCase()!=="coach"&&P("pdd.learn.intro",String(N.text).replace(/The lesson text writes "coach"[^\n]*$/,
'The lesson text writes "coach"; in this program every lesson, screen and message shows '+B+" instead (common build document, Roles).")),!j["scripts.order"]){var Z=C.
filter(function(g){return g.target&&L(g.extra,{}).text_order}).sort(function(g,I){return L(g.extra,{}).text_order-L(I.extra,{}).text_order}).map(function(g){return g.
target}).filter(function(g,I,q){return q.indexOf(g)===I});P("scripts.order",JSON.stringify(Z))}return A.length&&(r.program_overrides=x(e.program_overrides).concat(
A)),v("program_lessons")||(r.blocks=x(e.blocks).concat(qr(e,_,r))),r}function Hr(e,n){var t=String(e).split(`
`),r=t.findIndex(function(s){return/^\| Program \| Coach role shown in the apps as \|/.test(s)});if(r<0||t.some(function(s){return s.indexOf("| "+n.name+" |")===
0}))return e;for(var o=r+1;o<t.length&&/^\|/.test(t[o]);)o++;return t.splice(o,0,"| "+n.name+" | "+(n.coach_display_name||"Coach")+" |"),t.join(`
`)}function qr(e,n,t){var r=function(d){var l=x(t.specifics).filter(function(u){return u.program===n.key&&u.item===d})[0];return l?String(l.value):""},o=x(e.blocks).
filter(function(d){return d.type==="lesson"&&/\.program$/.test(String(L(d.meta,{}).lesson_id||""))}),s=n.coach_display_name||"Coach",i=["Consumption transfer","\
Grant"].map(function(d){var l=r(d);return l&&!/^Not set$/.test(l)?d+": "+l.replace(/\s*\*\*[^*]+\*\*[^]*$/,""):""}).filter(Boolean),c=r("Graduation").replace(/\s*\*\*[^*]+\*\*[^]*$/,
"");return["coach","enum"].map(function(d){var l=o.filter(function(m){return L(m.meta,{}).role===d}).sort(U)[0]||{order:0},u=["Screen 1. What "+n.name+" is. "+n.
name+" is a graduation program: it works with women in the poorest households until each can earn a steady living."];return i.length&&u.push("Screen 2. What eac\
h woman gets. "+i.join(" ")),c&&u.push("Screen 3. How she graduates. "+c),u.push("Screen "+(u.length+1)+". Your role. "+(d==="coach"?"You are the "+s.toLowerCase()+
". The lessons that follow teach your work in the order it happens.":"You are the enumerator: you run the surveys and the graduation assessment. The lessons tha\
t follow teach them.")),u.push("Review note: generated from this program's settings (its PDD section 5). Dimagi writes the final text before a build (S11)."),{key:"\
lesson."+d+".program@"+n.key,type:"lesson",title:"The program and your role",summary:"",body:u.join(`

`),used_by:[],program:n.key,revision_of:"",status:"generated",source:"Generated from the program's settings",order:(Number(l.order)||0)-.5,meta:{lesson_id:d+".p\
rogram",role:d,role_label:d==="coach"?s:"Enumerator",tags:n.name,preface:""}}})}function at(e,n){e=Se(e,n);var t=x(e.components).filter(function(p){return p.code}),
r=ue(t),o=ue(e.blocks),s=ue(e.choices),i=x(e.programs),c=ue(i),d=function(p){return o[p]?o[p].body:""},l={},u=Ie(c[n]);l.modules=t.map(function(p){return{code:p.
code,name:u?p.name:p.pdd_name||p.name,order:p.library_order,intro:p.intro||""}}),l.module_renames=u?t.filter(function(p){return p.pdd_name&&p.pdd_name!==p.name}).
map(function(p){return[p.pdd_name,p.name]}):[],l.options=x(e.variants).filter(function(p){return r[p.component]}).map(function(p){return{option_id:p.key,module:(r[p.
component]||{}).code,name:p.name,id_note:p.id_note||"",not_used_label:p.not_used_label||"",order:p.order,segments:x(L(p.sections,[])).map(function(v){return{key:v.
key,label:v.label,text:v.text!=null?v.text:d(v.block)}})}});var m=x(e.program_components),f={};return m.forEach(function(p){Object.keys(L(p.values,{})).forEach(
function(v){f[p.program+"|"+v]=!0})}),l.setting_defs=x(e.choices).filter(function(p){return!p.only_if_set||n&&f[n+"|"+p.key]}).map(function(p){return{key:p.key,
option:p.variant,form:p.table,name:p.label,allowed_values:p.allowed_values,order:p.order}}),l.library_texts=x(e.doc_texts),l.programs=i,l.program_choices=m.map(
function(p){return{program:p.program,module:(r[p.component]||{}).code,option:p.enabled&&p.variant||"",table_label:p.table_label||"",intro:p.intro||""}}),l.program_settings=
[],m.forEach(function(p){var v=L(p.values,{});Object.keys(v).forEach(function(_){l.program_settings.push({program:p.program,setting:_,value:We(s[_],v[_],c[p.program])})})}),
l.program_texts=x(e.program_overrides),l.scripts=x(e.blocks).filter(function(p){return p.type==="script"&&!p.revision_of}).map(function(p){var v=L(p.meta,{});return{
key:v.script_key,program:p.program||"",heading:p.title,text:p.body,programs:v.programs||""}}),l.lessons=ve(e,"lesson",n).map(function(p){var v=L(p.meta,{});return{
lesson_id:v.lesson_id,program:p.program||"",role:v.role,role_label:v.role_label,title:p.title,tags:v.tags,text:p.body,preface:v.preface||"",order:p.order}}),l.sessions=
[],i.forEach(function(p){x(e.blocks).filter(function(v){var _=L(v.meta,{});return(v.type==="coaching_session"||v.type==="curriculum_intro")&&_.curriculum===(p.curriculum||
p.key)}).forEach(function(v){var _=L(v.meta,{});l.sessions.push({program:p.key,order:v.order,kind:_.kind,number:_.number,title:v.type==="curriculum_intro"?"":v.
title,text:v.body})})}),l.standards=ve(e,"standard",n).map(function(p){var v=L(p.meta,{});return{code:v.code,title:v.title,text:p.body,order:p.order}}),l.shared_sections=
ve(e,"shared_section",n).map(function(p){var v=L(p.meta,{});return{code:v.code,title:v.title,text:p.body,order:p.order}}),["criteria","script_uses","program_les\
sons","specifics"].forEach(function(p){l[p]=x(e[p])}),l}function js(e){var n=String(e||"").replace(/^What it does\.\s*/,"").split(`
`)[0],t=n.match(/^(.+?[.!?])(\s|$)/);return t?t[1]:n}function Me(e,n){var t=x(e.programs).filter(function(r){return r.key===n})[0];if(!t)throw new Error('No pro\
gram "'+n+'" in the library.');return t}function Rs(e){return String(e.based_on||e.key).split("-")[0]}function st(e,n){e=Se(e,n);var t=Me(e,n),r=[];x(e.open_questions).
slice().sort(U).forEach(function(i){var c=x(L(i.programs,[])),d=x(t.__wording);i.status!=="settled"&&(c.indexOf(n)>=0||c.indexOf(t.based_on)>=0||d.some(function(l){
return c.indexOf(l)>=0}))&&r.push({kind:"open-question",key:i.key,title:i.title,components:L(i.components,[]),blocks:L(i.blocks,[])})});var o=L(t.block_revisions,
{});x(e.blocks).forEach(function(i){var c=i.program===n||Object.keys(o).some(function(d){return o[d]===i.key});c&&/^reconstructed/.test(String(i.status||""))&&r.
push({kind:"reconstructed",key:i.key,title:i.title+": reconstructed, confirm with Sophie",detail:i.source||""})});var s=ue(e.choices);return x(e.program_components).
filter(function(i){return i.program===n&&i.enabled}).forEach(function(i){var c=L(i.values,{});Object.keys(c).forEach(function(d){var l=We(s[d],c[d],t);vr.test(l)&&
r.push({kind:"placeholder",key:d,title:((s[d]||{}).label||d)+": "+l})})}),x(e.specifics).filter(function(i){return i.program===n&&vr.test(String(i.value))}).forEach(
function(i){r.push({kind:"placeholder",key:"specifics:"+i.item,title:i.item})}),x(e.program_changes).filter(function(i){return i.program===n&&i.result==="skippe\
d"}).forEach(function(i){r.push({kind:"not-applied",key:i.delta_id,title:i.delta_id+" was not applied",detail:i.reason})}),r}var et=["Consumption transfer","Gra\
nt","Graduation"];function Ur(e,n){if(e=Se(e,n),!_n(e))throw new Error("generateSummary needs the component catalogue.");var t=Me(e,n),r=x(e.components).slice().
sort(function(w,E){return w.library_order-E.library_order}),o=ue(e.variants),s={};x(e.program_components).filter(function(w){return w.program===n}).forEach(function(w){
s[w.component]=w});var i=r.filter(function(w){return s[w.key]&&s[w.key].enabled&&s[w.key].variant}),c=String(t.coach_display_name||"coach").toLowerCase(),d=x(e.
phases).slice().sort(U),l=["# "+t.name+" "+(t.version||"")+" at a glance"];l.push(t.name+" is a graduation program. A "+c+" works with each woman; an independen\
t enumerator runs the surveys. It uses "+i.length+" of the "+r.length+" components in the PovGrad library, in "+d.length+" phases: "+d.map(function(w){return w.
name.charAt(0).toLowerCase()+w.name.slice(1)}).join("; ")+".");var u=x(e.specifics).filter(function(w){return w.program===n&&et.indexOf(w.item)>=0&&!/^placeholder/i.
test(String(w.value))}).sort(function(w,E){return et.indexOf(w.item)-et.indexOf(E.item)});u.length&&(l.push("## What she receives and when"),l.push(u.map(function(w){
return"- **"+w.item+":** "+String(w.value).replace(/\s*\*\*(Changed|Added|Removed) since[^]*$/,"").trim()}).join(`
`))),d.forEach(function(w){var E=r.filter(function(j){return j.phase===w.key}).sort(U),S=E.filter(function(j){return i.indexOf(j)>=0}).map(function(j){var A=o[s[j.
key].variant]||{};return"- **"+j.name+"** ("+(A.name||s[j.key].variant)+"): "+j.purpose}),C=E.filter(function(j){return i.indexOf(j)<0}).map(function(j){return j.
name});l.push("## "+w.name),S.length&&l.push(S.join(`
`)),C.length&&l.push("Not used: "+C.join(", ")+".")});var m=x(e.criteria).filter(function(w){return w.program===n}).sort(function(w,E){return w.number-E.number});
if(m.length){var f=s.graduation||{},p=L(f.values,{}),v=Object.keys(p).filter(function(w){return/\/rule$/.test(w)})[0];l.push("## Graduation"),l.push("A woman gr\
aduates when she meets "+(v?We(null,p[v]):"the program's rule")+", measured by the enumerator:"),l.push(m.map(function(w){return"- "+String(w.criterion).replace(
/\s*\(required\)\s*/i,"").replace(/\s*\*\*(Changed|Added|Removed) since.*$/,"")+(w.required?" (required)":"")}).join(`
`))}var _=st(e,n),h=ue(e.blocks);if(_.length){l.push("## Still to decide");var b=[["open-question","Open questions"],["reconstructed","Wording to confirm with S\
ophie Feintuch"],["placeholder","Placeholders to set before launch"],["not-applied","Changes not applied"]];b.forEach(function(w){var E=_.filter(function(C){return C.
kind===w[0]});if(E.length){var S=E.map(function(C){return C.kind==="open-question"?C.title.replace(/[.:\s]+$/,""):C.kind==="reconstructed"?(h[C.key]||{}).title||
C.key:C.kind==="not-applied"?C.key:C.title.replace(/:.*$/,"")});Ie(t)?l.push("**"+w[1]+"** ("+E.length+"):",S.map(function(C){return"- "+C}).join(`
`)):l.push("**"+w[1]+"** ("+E.length+"): "+S.join("; ")+".")}})}var k=x(e.program_changes).filter(function(w){return w.program===n});if(l.push("## Where this ve\
rsion comes from"),t.based_on){var y=x(e.programs).filter(function(w){return w.key===t.based_on})[0]||{},z=function(w){return k.filter(function(E){return E.result===
w}).length};l.push((y.name||t.based_on)+" "+(y.version||"")+" with Sophie Feintuch's changes since then: "+z("applied")+" applied, "+z("reconstructed")+" rebuil\
t from her emails (to confirm with her) and "+z("skipped")+" not applied. The design doc marks each change where it lands.")}else if(Ve(t))l.push("Imported from\
 the PovGrad option spec library v2"+(t.generated?" as generated on "+t.generated:"")+".");else if(t.copied_from){var M=x(e.programs).filter(function(w){return w.
key===t.copied_from})[0]||{};l.push("Started from "+((M.name||t.copied_from)+" "+(M.version||"")).trim()+".")}else{var O=x(e.programs).filter(function(w){return w.
key===x(t.__wording)[0]})[0];l.push("Started from scratch in the PovGrad library: the components, options and settings chosen here, with the library's rules for\
 everything else"+(O?" (where the latest programs word a thing differently, "+O.name+"'s wording, from its focus)":"")+". Wording from Sophie Feintuch's 10 Dec \
changes is not yet confirmed by her.")}return Le(l.join(`

`)+`
`,t)}function $r(e,n,t){t=t||{},e=Se(e,n);var r=Me(e,n),o=at(e,n),s=x(e.choices),i=ue(s),c=ue(e.variants),d={},l=function(h){h&&(d[h]=!0)};ve(e,"standard",n).forEach(
function(h){l(h.key)}),ve(e,"shared_section",n).forEach(function(h){l(h.key)});var u=x(e.program_components).filter(function(h){return h.program===n}),m=x(e.components).
slice().sort(function(h,b){return h.library_order-b.library_order}).map(function(h){var b=u.filter(function(M){return M.component===h.key})[0]||{},k=b.enabled&&
b.variant?c[b.variant]:null,y=L(b.values,{});k&&(x(L(k.sections,[])).forEach(function(M){l(M.block)}),x(e.blocks).filter(function(M){return M.type==="instrument"&&
x(L(M.used_by,[])).indexOf(k.key)>=0}).forEach(function(M){l(M.key)}));var z=x(e.variants).filter(function(M){return M.component===h.key&&(!k||M.key!==k.key)}).
sort(U).map(function(M){return{key:M.key,name:M.not_used_label||M.name,forms:x(L(M.adds,{}).forms)}});return{key:h.key,name:h.name,phase:h.phase,enabled:!!k,pdd_module:!!h.
code,variant:k?{key:k.key,name:k.name,adds:Wr(k)}:null,options_not_used:z,choices:k?s.filter(function(M){return M.variant===k.key&&(!M.only_if_set||y[M.key])}).
sort(function(M,O){return M.table-O.table||U(M,O)}).map(function(M){var O=y[M.key];return{key:M.key,label:M.label,kind:M.kind,unit:M.unit||"",value:O?O.value===
void 0?null:O.value:null,text:O?We(M,O,r):"",set:!!O}}):[]}}),f=De(o),p=$e(f,n);tt(f,p).forEach(function(h){l("script."+h.key+(h.program?"@"+h.program:""))}),x(
o.program_lessons).filter(function(h){return h.program===n&&h.lesson}).forEach(function(h){var b=ve(e,"lesson",n).filter(function(k){return L(k.meta,{}).lesson_id===
h.lesson&&(!k.program||k.program===(r.based_on||r.key))})[0];b&&l(b.key)}),x(e.blocks).filter(function(h){var b=L(h.meta,{});return(h.type==="coaching_session"||
h.type==="curriculum_intro")&&b.curriculum===(r.curriculum||r.key)}).forEach(function(h){l(h.key)});var v=x(o.program_lessons).filter(function(h){return h.program===
n}).sort(function(h,b){return h.role<b.role?-1:h.role>b.role?1:U(h,b)}),_=x(e.blocks).filter(function(h){var b=L(h.meta,{});return h.type==="coaching_session"&&
b.curriculum===(r.curriculum||r.key)}).sort(U);return{format:"povgrad-program/1",source:"povgrad-library",library_version:t.libraryVersion||"",program:{key:r.key,
name:r.name,version:r.version||"",status:r.status||"",based_on:r.based_on||"",generated:r.generated||"",replaces:r.replaces||"",coach_role:r.coach_display_name||
"Coach",savings_group_name:r.group_display_name||"",block_revisions:L(r.block_revisions,{})},components:m,blocks:Object.keys(d).sort(),criteria:x(e.criteria).filter(
function(h){return h.program===n}).sort(function(h,b){return h.number-b.number}).map(function(h){return{number:h.number,criterion:h.criterion,required:!!h.required,
alone_only:!!h.alone_only}}),changes:x(e.program_changes).filter(function(h){return h.program===n}).sort(U).map(function(h){return{id:h.delta_id,result:h.result,
change:h.change,target:h.target,location:h.location,source:h.source}}),undecided:st(e,n),lessons:v.map(function(h){return{role:h.role,order:Number(h.order),title:h.
title,lesson:h.lesson||""}}),curriculum:{title:r.curriculum_title||"",sessions:_.map(function(h){var b=L(h.meta,{});return{kind:b.kind,number:b.number,title:h.title.
replace(/^(Session|Financial education) \d+\.\s*/,"")}})},standards:ve(e,"standard",n).map(function(h){var b=L(h.meta,{});return{code:b.code,title:b.title,locked:!!b.
locked,decided:!!b.decided}}),shared_sections:ve(e,"shared_section",n).map(function(h){var b=L(h.meta,{});return{code:b.code,title:b.title}}),brace_words:Vr(e,n),
source_files:Gr(e,Object.keys(d))}}function Gr(e,n){var t={};return x(n).forEach(function(r){t[r]=!0}),x(e.blocks).filter(function(r){return r.type==="instrumen\
t"&&t[r.key]}).sort(U).map(function(r){var o=L(r.meta,{}).source_file;return o&&o.drive_file_id?{block:r.key,title:r.title,drive_file_id:String(o.drive_file_id),
name:String(o.name||r.title),mime_type:String(o.mime_type||""),published_by:String(o.published_by||"")}:null}).filter(Boolean)}function Wr(e){var n=L(e.adds,{});
return{forms:x(n.forms),roles:x(n.roles),payments:x(n.payments),lessons:x(n.lessons)}}function Vr(e,n){e=Se(e,n);for(var t=Me(e,n),r=rt(e,n),o={},s=/(^|[^{])\{([a-z][a-z \-]{1,40})\}(?!\})/g,
i;i=s.exec(r);)i[2]!=="braces"&&(o[i[2]]=!0);var c=function(p){return String(p||"").toLowerCase()},d=x(e.program_components).filter(function(p){return p.program===
n&&p.enabled}),l=d.map(function(p){return p.variant}),u=x(e.choices).filter(function(p){return l.indexOf(p.variant)>=0}),m={};d.forEach(function(p){var v=L(p.values,
{});Object.keys(v).forEach(function(_){m[_]=(v[_]||{}).text||""})});var f=x(e.specifics).filter(function(p){return p.program===n});return Object.keys(o).sort().
map(function(p){if(p==="coach")return{word:p,source:"program.coach_display_name"};if(p==="savings group"&&t.group_display_name)return{word:p,source:"program.gro\
up_display_name"};var v=u.filter(function(h){return[h.allowed_values,h.typing_note,h.help,m[h.key]].some(function(b){return c(b).indexOf("{"+p+"}")>=0})||c(h.label).
indexOf(p)>=0})[0];if(v)return{word:p,source:"choice:"+v.key};var _=f.filter(function(h){return c(h.item).indexOf(p)>=0})[0];return _?{word:p,source:"specifics:"+
_.item}:{word:p,source:null}})}function Zr(e,n,t){t=t||{},e=Se(e,n);var r=Me(e,n),o=$r(e,n,t),s={program_summary:Ur(e,n),pdd:rt(e,n),common:Tr(e,n),learn:zr(e,n),
curriculum:Lr(e,n),program_json:o,undecided:o.undecided};return s.documents=[{kind:"pdd",title:(r.name+" PDD "+(r.version||"")).trim(),markdown:s.pdd},{kind:"co\
mmon",title:"PovGrad common build document",markdown:s.common},{kind:"summary",title:r.name+" "+(r.version||"")+" at a glance",markdown:s.program_summary},{kind:"\
learn",title:"PovGrad Learn lesson text",markdown:s.learn}],s.curriculum.split(`
`).filter(function(i){return i.trim()}).length>1&&s.documents.push({kind:"curriculum",title:r.curriculum_title||r.name+" curriculum",markdown:s.curriculum}),s.documents.
push({kind:"program-json",title:r.name+" "+(r.version||"")+" program.json",markdown:JSON.stringify(o,null,2)+`
`}),s}function Bs(e,n,t){t=t||{};var r=Me(e,n),o=Zr(e,n,t);return{program_id:t.programId!=null?String(t.programId):r.key,program_name:r.name,program_version:r.version||
"",library_version:t.libraryVersion||"",documents:o.documents,source_files:o.program_json.source_files.map(function(s){return{block:s.block,title:s.title,drive_file_id:s.
drive_file_id,name:s.name}})}}var Ns=["program_components","program_overrides","criteria","script_uses","program_lessons","specifics"];function Fs(e,n,t){var r={};
return Ns.forEach(function(o){r[o]=x(e[o]).filter(function(s){return s.program===n}).map(function(s){var i={};return Object.keys(s).forEach(function(c){["id","c\
reated_at","updated_at","created_by"].indexOf(c)<0&&(i[c]=s[c])}),i.program=t.key,JSON.parse(JSON.stringify(i))})}),r}function ot(e){var n=e||{},t=function(s,i){
return x(s).slice().sort(i||U)},r={phases:t(n.phases).map(function(s){return Object.assign({},s,{components:[]})}),components:t(n.components,function(s,i){return s.
library_order-i.library_order}).map(function(s){return Object.assign({},s,{variants:[]})}),variants:t(n.variants).map(function(s){return Object.assign({},s,{sections:L(
s.sections,[]),adds:L(s.adds,{}),choices:[]})}),choices:t(n.choices,function(s,i){return s.table-i.table||U(s,i)}).map(function(s){return Object.assign({},s,{options:L(
s.options,[])})}),blocks:t(n.blocks).map(function(s){return Object.assign({},s,{used_by:L(s.used_by,[]),meta:L(s.meta,{})})}),programs:x(n.programs).map(function(s){
return Object.assign({},s,{block_revisions:L(s.block_revisions,{}),components:{}})}),openQuestions:t(n.open_questions).map(function(s){return Object.assign({},s,
{components:L(s.components,[]),blocks:L(s.blocks,[]),programs:L(s.programs,[])})})},o={};return["phases","components","variants","choices","blocks","programs","\
openQuestions"].forEach(function(s){o[s]=ue(r[s])}),r.components.forEach(function(s){o.phases[s.phase]&&o.phases[s.phase].components.push(s.key)}),r.variants.forEach(
function(s){o.components[s.component]&&o.components[s.component].variants.push(s.key)}),r.choices.forEach(function(s){o.variants[s.variant]&&o.variants[s.variant].
choices.push(s.key)}),x(n.program_components).forEach(function(s){var i=o.programs[s.program];i&&(i.components[s.component]=Object.assign({},s,{values:L(s.values,
{})}))}),r.programs.forEach(function(s){r.components.forEach(function(i){s.components[i.key]||(s.components[i.key]={program:s.key,component:i.key,enabled:!!i.required,
variant:i.variants[0]||"",values:{},table_label:"",intro:"",note:""})})}),r.byKey=o,r}function Hs(e){for(var n=String(e||"").split(`
`),t=[],r=0,o=function(u){for(var m=[],f="",p=u.trim().replace(/^\|/,"").replace(/\|$/,""),v=0;v<p.length;v++){if(p[v]==="\\"&&p[v+1]==="|"){f+="|",v++;continue}
if(p[v]==="|"){m.push(f.trim()),f="";continue}f+=p[v]}return m.push(f.trim()),m};r<n.length;){var s=n[r];if(!s.trim()){r++;continue}var i=s.match(/^(#{1,6}) (.*)$/);
if(i){t.push({type:"heading",level:i[1].length,text:i[2]}),r++;continue}if(/^\|/.test(s)){for(var c=[];r<n.length&&/^\|/.test(n[r]);)/^\|(\s*-{3,}\s*\|)+\s*$/.test(
n[r])||c.push(o(n[r])),r++;t.push({type:"table",rows:c});continue}if(/^(- |\d+\. )/.test(s)){for(var d=/^\d+\. /.test(s),l=[];r<n.length&&/^(- |\d+\. )/.test(n[r]);)
l.push(n[r].replace(/^(- |\d+\. )/,"")),r++;t.push({type:"list",ordered:d,items:l});continue}t.push({type:"para",text:s}),r++}return t}function qs(e){var n=String(
e||"").split(/(\*\*[^*]+\*\*)/);return n.filter(function(t){return t!==""}).map(function(t){return/^\*\*[^*]+\*\*$/.test(t)?{text:t.slice(2,-2),bold:!0}:{text:t,
bold:!1}})}var Yr=["phases","components","variants","choices","blocks","doc_texts","programs","open_questions","import_flags","library_rules"],bn=["program_components","pr\
ogram_overrides","criteria","script_uses","program_lessons","specifics","program_changes"],Us=["lesson","script_use","criterion","specific","wording","block","i\
ntro","table_label","curriculum","family"],$s=["form","lesson","script","coaching_session","curriculum_intro","instrument","standard","shared_section"];function Qr(e){
let n=new Set,t=[];for(let r of e){let o=r&&r.id!=null?"id:"+r.id:JSON.stringify(r);n.has(o)||(n.add(o),t.push(r))}return t}async function lt(e,n,t={}){let r=t.
limit||2e3,o=t.where||void 0,s=(u,m)=>e.query(n,u?{where:u,limit:r,order:m}:{limit:r,order:m}),i=await s(o,"created_at");if(!Array.isArray(i))throw new Error('R\
eading "'+n+'" returned no list.');if(i.length<r)return i;let c=t.splitBy;if(c&&c.values&&c.values.length&&!(o&&c.field in o)){let u=[];for(let m of c.values)u.
push(...await lt(e,n,{limit:r,where:Object.assign({},o,{[c.field]:m})}));return Qr(u)}let d=await s(o,"-created_at"),l=Qr(i.concat(d));if(l.length>=2*r)throw new Error(
'"'+n+'" holds more than '+2*r+" records, more than this page can read. Archive old records or ask for the page to read it in parts.");return l}async function na(e,n,t=2e3){
let r={},o=0,s=Yr.length+bn.length,i=()=>{o++,n&&n(o/s)};await Promise.all(Yr.map(async d=>{let l=d==="blocks"?{field:"type",values:$s}:d==="library_rules"?{field:"\
kind",values:Us}:null;r[d]=await lt(e,d,l?{limit:t,splitBy:l}:{limit:t}),i()}));let c=(r.programs||[]).map(d=>d.key);return await Promise.all(bn.map(async d=>{r[d]=
await lt(e,d,{limit:t,splitBy:{field:"program",values:c}}),i()})),r}function Gs(e){if(e==null||e==="")return!0;if(Array.isArray(e))return e.length===0;if(typeof e==
"object"){if("amount"in e)return e.amount==null||e.amount==="";if("min"in e||"max"in e)return(e.min==null||e.min==="")&&(e.max==null||e.max==="")}return typeof e==
"number"?Number.isNaN(e):!1}function wn(e,n,t,r){let o=Object.assign({},n||{});return Gs(r)?(delete o[t.key],o):(o[t.key]={value:r,text:e.pgFormatValue(t,r)},o)}function ta(e,n,t,r){return t?e.pgValueText(n,t,r):""}function ra(e,n){let t=r=>String(r??"").toLowerCase().replace(/[^a-z0-9]+/g,"");return t(e)!==t(n)}function ct(e){
return/placeholder|to be set|set before launch|tbd/i.test(String(e||""))}function ut(e,n,t){if(t&&t.required&&!n)return e;let r=Object.assign({},e,{enabled:!!n});
return n&&!r.variant&&t&&t.variants&&t.variants.length&&(r.variant=t.variants[0]),r}function pt(e,n){let t={};return Object.keys(e.values||{}).forEach(r=>{r.indexOf(
n+"#")===0&&(t[r]=e.values[r])}),Object.assign({},e,{variant:n,values:t})}function dt(e,n){let t=(e.program_components||[]).slice(),r=t.findIndex(o=>o.program===
n.program&&o.component===n.component);return r>=0?t[r]=n:t.push(n),Object.assign({},e,{program_components:t})}function aa(e){return{program:e.program,component:e.
component,enabled:!!e.enabled,variant:e.variant||"",values:e.values||{},table_label:e.table_label||"",intro:e.intro||"",note:e.note||""}}function Ze(e){let n=new Map;
for(let t of e){let r=String(t).trim().toLowerCase();r&&!n.has(r)&&n.set(r,String(t).trim())}return Array.from(n.values())}function kn(e,n){let t=e.byKey.programs[n];
return t?e.components.filter(r=>t.components[r.key]&&t.components[r.key].enabled&&t.components[r.key].variant):[]}function xn(e,n,t,r){let o=kn(n,r),s=n.byKey.programs[r],
i=o.map(u=>n.byKey.variants[s.components[u.key].variant]).filter(Boolean),c=u=>i.flatMap(m=>m.adds&&m.adds[u]||[]),d=[];try{d=e.pgUndecided(t,r)}catch{d=[]}let l=o.
reduce((u,m)=>{let f=s.components[m.key],p=n.byKey.variants[f.variant];return u+(p?p.choices.filter(v=>!n.byKey.choices[v].only_if_set&&!f.values[v]).length:0)},
0);return{componentsOn:o.length,componentsTotal:n.components.length,roles:Ze(c("roles")),forms:Ze(c("forms")),payments:c("payments").length,paymentNotes:c("paym\
ents"),lessons:(()=>{try{return Je(e,t,r,"program_lessons").map(u=>u.role+":"+(u.lesson||u.title))}catch{return Ze(c("lessons"))}})(),undecided:d,unsetChoices:l,
variants:i}}function Ws(e,n){let t=String(n.location||""),r=t.match(/^(option|choice):([^:#]+)/);if(r){let s=r[2],i=e.byKey.variants[s];return[i?i.component:s.split(
".")[0]]}let o=t.match(/^block:(.+)$/);if(o){let s=e.byKey.blocks[o[1]];if(!s)return[];let i=(s.used_by||[]).map(c=>e.byKey.variants[c]?e.byKey.variants[c].component:
c);return Ze(i.filter(c=>e.byKey.components[c]))}return[]}function sa(e,n,t){let r={byComponent:{},general:[]};return(n.program_changes||[]).filter(o=>o.program===
t).slice().sort((o,s)=>(o.order||0)-(s.order||0)).forEach(o=>{let s=Ws(e,o);s.length||r.general.push(o),s.forEach(i=>{(r.byComponent[i]=r.byComponent[i]||[]).push(
o)})}),r}function Sn(e,n){let t=e.byKey.programs[n],r={byComponent:{},general:[]};return t&&e.openQuestions.filter(o=>o.status!=="settled"&&(o.programs.indexOf(
n)>=0||t.based_on&&o.programs.indexOf(t.based_on)>=0||t.copied_from&&o.programs.indexOf(t.copied_from)>=0)).forEach(o=>{o.components.length||r.general.push(o),o.
components.forEach(s=>{(r.byComponent[s]=r.byComponent[s]||[]).push(o)})}),r}function oa(e,n){let t=e.byKey.programs[n],r={};if(!t)return r;let o=new Set(Object.
values(t.block_revisions||{}));return e.blocks.filter(s=>/^reconstructed/.test(String(s.status||""))&&(s.program===n||o.has(s.key))).forEach(s=>{Ze((s.used_by||
[]).map(c=>e.byKey.variants[c]?e.byKey.variants[c].component:c).filter(c=>e.byKey.components[c])).forEach(c=>{(r[c]=r[c]||[]).push(s)})}),r}function Cn(e,n){let t=n||
{},r=c=>(c.name+" "+(c.version||"")).trim(),o=e.copied_from&&e.copied_from!==e.based_on?e.copied_from:"",s=o?t[o]:null;if(s)return{kind:"copy",label:"Started fr\
om "+r(s),from:s};if(o)return{kind:"copy",label:"Started from another program",from:null};let i=e.based_on?t[e.based_on]:null;return i?{kind:"revision",label:"B\
ased on "+r(i),from:i}:e.status==="published"?{kind:"baseline",label:"Baseline, as imported",from:null}:{kind:"scratch",label:"Started from scratch",from:null}}
function ft(e){return!!(e&&e.host&&e.host.available)}var Vs="link-program";function Jr(e){return{program_id:e.key,program_name:e.name||"",program_version:e.version||
""}}async function ia(e,n){if(!ft(e))throw new Error("This page is not framed by an opportunity.");return await e.host.emit(Vs,Jr(n)),Jr(n)}function la(e){return!!(e&&
e.page&&e.page.setParams)&&!(e.host&&e.host.available)}function ca(e,n){let t=(e.programs||[]).find(o=>o.key===n);if(t&&t.changed_on)return String(t.changed_on);
let r=t&&t.updated_at?t.updated_at:"";return bn.forEach(o=>(e[o]||[]).forEach(s=>{s.program===n&&s.updated_at&&s.updated_at>r&&(r=s.updated_at)})),r}function Qe(e=new Date){
return e.getFullYear()+"-"+String(e.getMonth()+1).padStart(2,"0")+"-"+String(e.getDate()).padStart(2,"0")}function ua(e,n,t){let r=(e.programs||[]).find(o=>o.key===
n);return!r||r.id==null||r.changed_on===t?null:{action:"update_programs",record:r.id,input:{changed_on:t}}}function En(e){return String(e||"").toLowerCase().normalize(
"NFKD").replace(/[̀-ͯ]/g,"").replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"").slice(0,40)||"program"}function mt(e,n){let t=new Set((e.programs||[]).map(o=>o.
key)),r=En(n);if(!t.has(r))return r;for(let o=2;;o++)if(!t.has(r+"-"+o))return r+"-"+o}var Zs=["key","name","display_name","short_name","version","generated","r\
eplaces","prior_version","prior_apps","changed_on","status","published","coach_display_name","group_display_name","curriculum_title","curriculum","copied_from",
"based_on","block_revisions","summary","notes"];function pa(e,n,t,r){let o=r.key||mt(n,r.name),s=String(r.name||"").trim(),i=String(r.version||"v0.1").trim(),c=[];
if(r.fromKey){let d=(n.programs||[]).find(m=>m.key===r.fromKey);if(!d)throw new Error('There is no program "'+r.fromKey+'" to start from.');let l={};Zs.forEach(
m=>{d[m]!==void 0&&(l[m]=d[m])}),Object.assign(l,{key:o,name:s,display_name:s,short_name:s.split(/\s+/)[0],version:i,status:"draft",published:!1,generated:"",replaces:"",
changed_on:r.today||Qe(),copied_from:d.key,based_on:d.based_on||d.key,curriculum:d.curriculum||d.key,block_revisions:e.pgJson?e.pgJson(d.block_revisions,{}):d.block_revisions||
{},summary:s+" "+i+", started from "+d.name+" "+(d.version||"")+".",notes:""}),c.push({action:"create_programs",collection:"programs",input:l});let u=e.planProgramCopy(
n,d.key,{key:o});return bn.forEach(m=>(u[m]||[]).forEach(f=>c.push({action:"create_"+m,collection:m,input:f}))),{key:o,steps:c}}return c.push({action:"create_pr\
ograms",collection:"programs",input:{key:o,name:s,display_name:s,short_name:s.split(/\s+/)[0],version:i,status:"draft",published:!1,generated:"",replaces:"",changed_on:r.
today||Qe(),prior_version:"",prior_apps:"",coach_display_name:"Coach",group_display_name:"",curriculum_title:"",curriculum:"",copied_from:"",based_on:"",block_revisions:{},
summary:s+" "+i+", started from scratch.",notes:""}}),t.components.forEach(d=>{c.push({action:"create_program_components",collection:"program_components",input:{
program:o,component:d.key,enabled:!!d.required,variant:d.variants[0]||"",values:{},table_label:"",intro:"",note:""}})}),{key:o,steps:c}}var Xr=200;async function da(e,n,{
onProgress:t=()=>{}}={}){if(!e.length)return;let r=[{action:e[0].action,inputs:[e[0].input]}],o=new Map;e.slice(1).forEach(i=>o.set(i.action,(o.get(i.action)||[]).
concat([i.input]))),o.forEach((i,c)=>{for(let d=0;d<i.length;d+=Xr)r.push({action:c,inputs:i.slice(d,d+Xr)})});let s=0;for(let i of r)await n(i.action,i.inputs),
s+=i.inputs.length,t(s,e.length)}function Ys(e,n,t,r={}){return e.buildStartRunPayload(n,t,{programId:r.programId!=null?r.programId:t,libraryVersion:r.libraryVersion||
""})}async function fa(e,n,t,r,o={}){let s=n&&n.host;if(!s||!s.available)return{emitted:!1,reason:"no-host"};let i=Ys(e,t,r,o);return await s.emit("start-run",i),
{emitted:!0,payload:i}}function ma(e,n){let t=En(n.name+" "+(n.version||"")),r=s=>s.kind==="program-json"?".json":".md",o=s=>s.kind==="program-json"?t+"-program":
t+"-"+s.kind;return e.documents.map(s=>({kind:s.kind,title:s.title,name:o(s)+r(s),mime:s.kind==="program-json"?"application/json":"text/markdown",text:s.markdown}))}
function ha({delay:e=700,onState:n=()=>{},now:t=()=>Date.now(),setTimer:r=setTimeout,clearTimer:o=clearTimeout}={}){let s=new Map,i=new Map,c=0,d=null,l=null,u=()=>n(
{pending:i.size,saving:c,error:d,savedAt:l});async function m(f){let p=i.get(f);if(i.delete(f),s.delete(f),!!p){c++,u();try{await p(),d=null,l=t()}catch(v){d=v&&
v.message||String(v)}finally{c--,u()}}}return{save(f,p){i.set(f,p),s.has(f)&&o(s.get(f)),s.set(f,r(()=>m(f),e)),u()},async flushAll(){await Promise.all(Array.from(
i.keys()).map(f=>(o(s.get(f)),m(f))))},state(){return{pending:i.size,saving:c,error:d,savedAt:l}}}}function oe(e,n){let t=e&&(e.message||e.error)||String(e||""),
r=n?"Could not "+n+". ":"";return/role|permission|forbidden|refused|403/i.test(t)?r+"You need the editor role on this app to change it.":/network|failed to fetch|timeout/i.
test(t)?r+"The connection to canopy dropped. Try again in a moment.":r+(t?t.replace(/^Error:\s*/,"").replace(/([^.])$/,"$1."):"Something went wrong.")}function va(e,n){
return oe(e,"create the program").replace(/\s*Nothing was saved\.?$/,"")+(n?" Records made so far stay; ask an editor to remove them, or try again with another \
name.":" Nothing was saved.")}function ga(e){return e?{primary:{id:"start-run",label:"Start Build Run",icon:"rocket"},secondary:{id:"download-pack",label:"Downl\
oad Build Pack",icon:"download"}}:{primary:{id:"download-pack",label:"Download Build Pack",icon:"download"},secondary:{id:"how-builds-start",label:"How builds s\
tart",icon:"circle-help"}}}var ya="A build run starts from the opportunity's Program Design tab in ace-web, which opens this program there.",Qs="https://labs.co\
nnect.dimagi.com/ace/";function _a(e){let n=String(e&&e.ace_web_url||"").trim();return/^https:\/\//.test(n)?n:Qs}function ba(e){let t=(e&&e.components||[]).filter(l=>l.enabled&&l.pdd_module!==!1).map(l=>({component:l.name,labels:(l.choices||[]).filter(u=>!u.set).map(u=>u.label)})).
filter(l=>l.labels.length),r=t.reduce((l,u)=>l+u.labels.length,0),o=e&&e.undecided||[],s=l=>o.filter(u=>u.kind===l).length,c=[[r,"setting","left open"],[s("open\
-question"),"open question","in the library"],[s("reconstructed"),"wording","to confirm"],[s("placeholder"),"placeholder","to set"],[s("not-applied"),"change","\
not applied"]].filter(l=>l[0]).map(l=>W(l[0],l[1])+" "+l[2]),d=c.length>1?c.slice(0,-1).join(", ")+" and "+c[c.length-1]:c[0]||"";return{total:r+o.length,settings:t,
words:d.charAt(0).toUpperCase()+d.slice(1)}}function W(e,n,t){return e+" "+(e===1?n:t||n+"s")}var Mn="community-entry.walk#0/focus";function wa(e,n,t){return e.
pgFocus(n,t)}function ka(e,n,t){return Object.assign({},e,{programs:(e.programs||[]).map(r=>r.key===n?Object.assign({},r,t):r)})}function ht(e){return(e.library_rules||
[]).filter(n=>n.kind==="curriculum").map(n=>({value:n.target,label:n.label||n.target,focus:n.focus||""}))}function xa(e,n){if(!n)return{curriculum:"",curriculum_title:""};
if(n==="none")return{curriculum:"none",curriculum_title:""};let t=ht(e).find(r=>r.value===n);return{curriculum:n,curriculum_title:t?t.label:""}}function Je(e,n,t,r){
return(e.pgResolve(n,t)[r]||[]).filter(s=>s.program===t).slice().sort((s,i)=>(Number(s.number!=null?s.number:s.order)||0)-(Number(i.number!=null?i.number:i.order)||
0))}function Sa(e,n,t){return(e[t]||[]).some(r=>r.program===n)}function vt(e,n,t,r,o={}){let s=(e[t]||[]).filter(d=>d.program!==n),i=(e[t]||[]).filter(d=>d.program===n).sort((d,l)=>(Number(d.number!=null?d.number:d.order)||
0)-(Number(l.number!=null?l.number:l.order)||0)),c=r.map((d,l)=>{let u=o[l]!=null?o[l]:i[l]&&i[l].id;return Object.assign({},d,{program:n},u!=null?{id:u}:{})});
return Object.assign({},e,{[t]:s.concat(c)})}var Ca=/\{criterion [^}]+\}/g,Kr=(e,n)=>{if(e==null||e==="")return n;if(typeof e=="string")try{return JSON.parse(e)}catch{
return n}return e},Js=e=>e.replace(/[.*+?^${}()|[\]\\]/g,"\\$&");function Xs(e,n){return(e.library_rules||[]).filter(t=>t.kind==="criterion"&&Kr(t.when,[]).indexOf(
n)>=0).sort((t,r)=>(t.order||0)-(r.order||0)).map(t=>{let r=Kr(t.extra,{});return{key:t.key,label:t.label,question:t.text,evidence:r.evidence||"",required:!!r.required,
alone_only:!!r.alone_only,thresholds:String(t.label).match(Ca)||[]}})}function Ea(e,n,t,r){let o=Xs(n,r),s=Je(e,n,t,"criteria");return o.map(i=>{let c=new RegExp(
"^"+Js(i.label).replace(/\\\{criterion [^}]+\\\}/g,"(.+?)")+"$","s"),d=s.find(m=>c.test(String(m.criterion))),l=d?String(d.criterion).match(c):null,u=i.thresholds.
map((m,f)=>l&&l[f+1]!==m?l[f+1]:"");return Object.assign({},i,{included:!!d,requiredNow:d?!!d.required:i.required,values:u})})}function Ma(e,n){return n.filter(
t=>t.included).map((t,r)=>{let o=0,s=t.label.replace(Ca,i=>{let c=(t.values||[])[o++];return c&&String(c).trim()?String(c).trim():i});return{program:e,number:r+
1,criterion:s,question:t.question,evidence:t.evidence,required:!!t.requiredNow,alone_only:!!t.alone_only}})}function Oa(e,n,t,r,o){return Je(e,n,t,"specifics").
map((s,i)=>({program:t,order:i+1,item:s.item,value:s.item===r?o:s.value}))}function gt(e){return/\{\{(coach|group|curriculum_title)\}\}/.test(String(e.value))}function Ye(e,n="\
or"){let t=e.filter(Boolean);return t.length<=1?t.join(""):t.slice(0,-1).join(", ")+" "+n+" "+t[t.length-1]}function ea(e){let n=(e.options||[]).map(t=>t.label);
switch(e.kind){case"single_select":return n.length?"Pick one: "+Ye(n)+".":"Pick one option.";case"multi_select":return n.length?"Pick any of: "+Ye(n,"and")+".":
"Pick any that apply.";case"yes_no":return n.length?"Choose "+Ye(n)+".":"Choose yes or no.";case"number":return e.range?"A range: a number from and a number to.":
"A number.";case"money":return"An amount of money, with its currency.";default:return"Words the documents print as written."}}function ye(e){let n=String(e||"").
trim();return n?/[.!?)"]$/.test(n)?n:n+".":""}function Aa(e,n){let t=[],r=String(e.explain||"").trim(),o=String(e.help||"").trim(),s=[];r?(t.push(ye(r)),s.push(
o?ye(o):ea(e))):t.push(o?ye(o):ea(e)),e.typing_note&&t.push(ye(e.typing_note)),e.unit&&s.push("Unit: "+e.unit+"."),e.range&&s.push("Set as a range: from and to."),
e.kind==="money"&&e.currency&&s.push("Currency: "+e.currency+"."),e.default!=null&&e.default!==""?s.push("Default: "+(typeof e.default=="object"?JSON.stringify(
e.default):String(e.default))+"."):s.push('If you leave it unset, the design doc marks it "To decide" and ACE lists it for you to confirm.'),e.only_if_set&&s.push(
"Printed in the design doc only when this program sets it.");let i=[["Key",e.key],["Kind",e.kind]];return n&&i.push(["Part of",n.name+" ("+n.key+")"]),e.explain_source&&
i.push(["Explained from",e.explain_source]),{title:e.label,lines:t.filter(Boolean),quiet:s.filter(Boolean).join(" "),reference:i}}function yt(e){let n=[];e.purpose&&
n.push(ye(e.purpose)),e.description&&e.description.trim()!==String(e.purpose||"").trim()&&n.push(ye(e.description)),e.required&&e.required_basis&&n.push("Always\
 on: "+ye(e.required_basis)),n.length||n.push(e.name+".");let t=[["Key",e.key]];return e.code&&t.push(["Code",e.code]),e.pdd_name&&e.pdd_name!==e.name&&t.push([
"PDD name",e.pdd_name]),{title:e.name,lines:n,reference:t}}function Ks(e){let n=e&&e.adds||{},t=[];return(n.forms||[]).length&&t.push(W(n.forms.length,"form")),
(n.lessons||[]).length&&t.push(W(n.lessons.length,"lesson")),(n.roles||[]).length&&t.push("roles: "+n.roles.join(", ")),t.join(" · ")}function On(e){let n=[];e.
when_to_choose&&n.push("When to choose it: "+ye(e.when_to_choose)),e.summary&&n.push(ye(e.summary));let t=Ks(e);t&&n.push("Adds "+t+"."),n.length||n.push(e.name+
".");let r=[["Key",e.key]];e.status&&r.push(["Status",e.status]);let o=e.adds&&e.adds.forms||[];return o.length&&r.push(["Forms",o.join(", ")]),{title:e.name,lines:n,
reference:r}}var Xe={coach:{title:"Coach Role",lines:["The name every form, lesson and message uses for the coach role, for example Coach or Mentor."],reference:[
["Field","coach_display_name"]]},group:{title:"Group Name",lines:["What the app calls a savings group, for example farmer group or Business Savings Group."],reference:[
["Field","group_display_name"]]},focus:{title:"Focus",lines:["Where Smallholder Seasonal and Kaduna-adjacent word a thing differently (scripts, some form wordin\
g, section 5), the library uses the wording that matches the focus.","The same setting as the walk's Focus."],reference:[["Choice","community-entry.walk#0/focus"]]},
curriculum:{title:"Curriculum",lines:["The session guides group sessions and home visits follow. Default: the one that matches the focus.","Needs Group sessions\
 or Individual coaching."],reference:[["Field","curriculum"]]}};var _t={link:'<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" /><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />',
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
1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z" />'},Pa={"home-search":"house","bar-chart":"chart-column"};function T({name:e,size:n=16,class:t,label:r}){let o=Pa[e]||e,s=_t[o]||_t["circle-dot"];return a("svg",{class:"icon "+(t||""),width:n,height:n,viewBox:"0 0 24 2\
4",fill:"none",stroke:"currentColor","stroke-width":"2","stroke-linecap":"round","stroke-linejoin":"round","aria-hidden":r?void 0:"true",role:r?"img":void 0,"ar\
ia-label":r,dangerouslySetInnerHTML:{__html:s}})}function G({variant:e="secondary",size:n="md",icon:t,iconRight:r,children:o,class:s,busy:i,...c}){return a("but\
ton",{type:"button",class:`btn btn-${e} btn-${n} ${s||""}`,disabled:i||c.disabled,...c},i?a(T,{name:"loader-circle",class:"spin"}):t?a(T,{name:t}):null,o?a("spa\
n",null,o):null,r?a(T,{name:r}):null)}function Pn({checked:e,onChange:n,disabled:t,label:r,locked:o}){return a("button",{type:"button",role:"switch","aria-check\
ed":e?"true":"false","aria-label":r,class:"switch"+(e?" on":"")+(o?" locked":""),disabled:t,onClick:()=>!t&&n(!e)},a("span",{class:"switch-thumb"},o?a(T,{name:"\
lock",size:10}):null))}function ee({tone:e="neutral",icon:n,children:t,title:r,class:o}){return a("span",{class:`badge badge-${e} ${o||""}`,title:r},n?a(T,{name:n,
size:12}):null,t)}function Tn({options:e,value:n,onChange:t,disabled:r,label:o,columns:s}){let i=me([]),c=Math.max(0,e.findIndex(l=>l.value===n)),d=(l,u)=>{let m=l.
key==="ArrowRight"||l.key==="ArrowDown"?1:l.key==="ArrowLeft"||l.key==="ArrowUp"?-1:0;if(!m)return;l.preventDefault();let f=(u+m+e.length)%e.length;r||t(e[f].value),
i.current[f]&&i.current[f].focus()};return a("div",{class:"option-cards",role:"radiogroup","aria-label":o,style:s?{gridTemplateColumns:`repeat(${s}, minmax(0, 1\
fr))`}:null},e.map((l,u)=>{let m=l.value===n,f=a("button",{type:"button",role:"radio","aria-checked":m?"true":"false",tabIndex:u===c?0:-1,ref:p=>{i.current[u]=p},
class:"option-card"+(m?" selected":""),disabled:r,onClick:()=>t(l.value),onKeyDown:p=>d(p,u)},a("span",{class:"option-card-head"},a("span",{class:"radio-dot","a\
ria-hidden":"true"}),a("span",{class:"option-card-title"},l.label),l.badge),l.description?a("span",{class:"option-card-desc"},l.description):null,l.meta?a("span",
{class:"option-card-meta"},l.meta):null);return l.info?a("div",{class:"option-card-wrap"},f,l.info):f}))}function Ke({options:e,value:n,onChange:t,disabled:r,label:o,
size:s}){return a("div",{class:"segmented"+(s==="sm"?" segmented-sm":""),role:"radiogroup","aria-label":o},e.map(i=>a("button",{type:"button",role:"radio","aria\
-checked":i.value===n?"true":"false",disabled:r,class:"seg"+(i.value===n?" on":""),title:i.title,onClick:()=>t(i.value),onKeyDown:c=>{let d=e.findIndex(l=>l.value===
n);if(c.key==="ArrowRight"||c.key==="ArrowLeft"){c.preventDefault();let l=(d+(c.key==="ArrowRight"?1:-1)+e.length)%e.length;t(e[l].value);let u=c.currentTarget.
parentNode.children[l];u&&u.focus()}}},i.icon?a(T,{name:i.icon,size:14}):null,i.label,i.count!=null?a("span",{class:"seg-count"},i.count):null)))}function Ta({options:e,
values:n,onChange:t,disabled:r,label:o}){let s=new Set(n||[]);return a("div",{class:"chips",role:"group","aria-label":o},e.map(i=>{let c=s.has(i.value);return a(
"button",{type:"button",class:"chip"+(c?" on":""),"aria-pressed":c?"true":"false",disabled:r,onClick:()=>{let d=e.map(l=>l.value).filter(l=>l===i.value?!c:s.has(
l));t(d)}},c?a(T,{name:"check",size:12}):null,i.label)}))}function le({value:e,onCommit:n,placeholder:t,disabled:r,id:o,multiline:s,ariaLabel:i,type:c="text",prefix:d,
suffix:l,class:u,...m}){let[f,p]=R(e==null?"":String(e));ie(()=>{p(e==null?"":String(e))},[e]);let _={id:o,value:f,placeholder:t,disabled:r,"aria-label":i,class:"\
input-el",onInput:h=>p(h.currentTarget.value),onBlur:()=>{f!==(e==null?"":String(e))&&n(f)},onKeyDown:h=>{h.key==="Enter"&&!s&&h.currentTarget.blur(),h.key==="E\
scape"&&p(e==null?"":String(e))},...m};return a("div",{class:"input"+(r?" disabled":"")+(s?" input-multi":"")+" "+(u||"")},d?a("span",{class:"input-affix"},d):null,
s?a("textarea",{rows:3,..._}):a("input",{type:c,..._}),l?a("span",{class:"input-affix"},l):null)}function zn({value:e,options:n,onChange:t,disabled:r,id:o,placeholder:s,
ariaLabel:i}){return a("div",{class:"select"+(r?" disabled":"")},a("select",{id:o,value:e==null?"":String(e),disabled:r,"aria-label":i,onChange:c=>t(c.currentTarget.
value)},a("option",{value:""},s||"Not set"),n.map(c=>a("option",{value:String(c.value)},c.label))),a(T,{name:"chevron-down",size:16,class:"select-caret"}))}function Ln({
tabs:e,value:n,onChange:t,label:r}){return a("div",{class:"tabs",role:"tablist","aria-label":r},e.map(o=>a("button",{type:"button",role:"tab","aria-selected":o.
value===n?"true":"false",class:"tab"+(o.value===n?" on":"")+(o.muted?" tab-muted":""),tabIndex:o.value===n?0:-1,onClick:()=>t(o.value),onKeyDown:s=>{if(s.key!==
"ArrowRight"&&s.key!=="ArrowLeft")return;s.preventDefault();let c=(e.findIndex(l=>l.value===n)+(s.key==="ArrowRight"?1:-1)+e.length)%e.length;t(e[c].value);let d=s.
currentTarget.parentNode.children[c];d&&d.focus()}},o.icon?a(T,{name:o.icon,size:15}):null,o.label,o.count!=null?a("span",{class:"tab-count"},o.count):null)))}function za(e,n){
ie(()=>{if(!e)return;let t=r=>{r.key==="Escape"&&n()};return document.addEventListener("keydown",t),()=>document.removeEventListener("keydown",t)},[e,n])}function La(e,n){
ie(()=>{if(!e||!n.current)return;let t=document.activeElement,r=n.current.querySelector("[data-autofocus]")||n.current.querySelector("button, input, select, tex\
tarea, [tabindex]");return r&&r.focus(),()=>{t&&t.focus&&t.focus()}},[e])}function en({open:e,onClose:n,title:t,subtitle:r,children:o,footer:s,width:i}){let c=me(
null);return za(e,n),La(e,c),e?a("div",{class:"overlay",onClick:d=>{d.target===d.currentTarget&&n()}},a("aside",{class:"drawer",role:"dialog","aria-modal":"true",
"aria-label":typeof t=="string"?t:"Details",ref:c,style:i?{width:i}:null},a("header",{class:"drawer-head"},a("div",{class:"drawer-titles"},r?a("div",{class:"dra\
wer-sub"},r):null,a("h2",{class:"drawer-title"},t)),a(G,{variant:"ghost",size:"sm",icon:"x","aria-label":"Close",onClick:n})),a("div",{class:"drawer-body"},o),s?
a("footer",{class:"drawer-foot"},s):null)):null}var eo=0;function de({info:e,label:n}){let[t,r]=R(!1),[o,s]=R(null),i=me(null),c=me(null),d=me("info-"+ ++eo).current,
l=()=>{let m=i.current&&i.current.getBoundingClientRect();if(!m)return;let f=Math.min(320,window.innerWidth-16),p=Math.max(8,Math.min(m.left+m.width/2-24,window.
innerWidth-f-8)),v=m.bottom+6,_=c.current?c.current.offsetHeight:160,h=v+_>window.innerHeight-8&&m.top-_-6>8?m.top-_-6:v;s({left:p,top:h,width:f})};if(ie(()=>{if(!t)
return;l();let m=requestAnimationFrame(l),f=v=>{c.current&&!c.current.contains(v.target)&&i.current&&!i.current.contains(v.target)&&r(!1)},p=v=>{v.key==="Escape"&&
(v.stopPropagation(),r(!1),i.current&&i.current.focus())};return document.addEventListener("mousedown",f),document.addEventListener("keydown",p,!0),window.addEventListener(
"scroll",l,!0),window.addEventListener("resize",l),()=>{cancelAnimationFrame(m),document.removeEventListener("mousedown",f),document.removeEventListener("keydow\
n",p,!0),window.removeEventListener("scroll",l,!0),window.removeEventListener("resize",l)}},[t]),!e)return null;let u=n||e.title;return a("span",{class:"info"},
a("button",{type:"button",class:"info-btn"+(t?" on":""),ref:i,"aria-label":"About "+u,"aria-expanded":t?"true":"false","aria-controls":d,onClick:m=>{m.preventDefault(),
m.stopPropagation(),r(!t)}},a(T,{name:"info",size:13})),t?a("div",{class:"info-pop",id:d,role:"dialog","aria-label":u,ref:c,onClick:m=>m.stopPropagation(),style:o?
{left:o.left+"px",top:o.top+"px",width:o.width+"px"}:{visibility:"hidden"}},a("div",{class:"info-title"},e.title),e.lines.map(m=>a("p",{class:"info-line"},m)),e.
quiet?a("p",{class:"info-quiet"},e.quiet):null,e.reference&&e.reference.length?a("details",{class:"info-ref"},a("summary",null,"Reference"),a("dl",null,e.reference.
map(([m,f])=>a(K,null,a("dt",null,m),a("dd",null,f))))):null):null)}function bt({open:e,onClose:n,title:t,children:r,footer:o,width:s}){let i=me(null);return za(
e,n),La(e,i),e?a("div",{class:"overlay overlay-center",onClick:c=>{c.target===c.currentTarget&&n()}},a("div",{class:"modal",role:"dialog","aria-modal":"true","a\
ria-label":t,ref:i,style:s?{width:s}:null},a("header",{class:"modal-head"},a("h2",{class:"modal-title"},t),a(G,{variant:"ghost",size:"sm",icon:"x","aria-label":"\
Close",onClick:n})),a("div",{class:"modal-body"},r),o?a("footer",{class:"modal-foot"},o):null)):null}function _e({tone:e="info",icon:n,title:t,children:r,action:o}){
return a("div",{class:"callout callout-"+e,role:e==="error"?"alert":void 0},a(T,{name:n||(e==="warning"?"triangle-alert":e==="error"?"circle-alert":e==="success"?
"circle-check":"info"),size:18,class:"callout-icon"}),a("div",{class:"callout-text"},t?a("div",{class:"callout-title"},t):null,r?a("div",{class:"callout-body"},
r):null),o?a("div",{class:"callout-action"},o):null)}function Da({label:e}){return a("span",{class:"spinner",role:"status"},a(T,{name:"loader-circle",class:"spi\
n",size:18}),e?a("span",null,e):null)}function Dn({icon:e="search",title:n,children:t,action:r}){return a("div",{class:"empty"},a("span",{class:"empty-icon"},a(
T,{name:e,size:22})),a("div",{class:"empty-title"},n),t?a("div",{class:"empty-body"},t):null,r)}var no=0,An=new Set,Oe=[];function se(e,n="error"){let t=++no;Oe=
Oe.concat([{id:t,text:e,tone:n}]),An.forEach(r=>r(Oe)),setTimeout(()=>Ia(t),n==="error"?8e3:4e3)}function Ia(e){Oe=Oe.filter(n=>n.id!==e),An.forEach(n=>n(Oe))}function wt(){
let[e,n]=R(Oe);return ie(()=>(An.add(n),()=>An.delete(n)),[]),a("div",{class:"toasts","aria-live":"polite"},e.map(t=>a("div",{class:"toast toast-"+t.tone,key:t.
id},a(T,{name:t.tone==="error"?"circle-alert":"circle-check",size:18}),a("span",null,t.text),a("button",{type:"button",class:"toast-x","aria-label":"Dismiss",onClick:()=>Ia(
t.id)},a(T,{name:"x",size:14})))))}function ja(e){if(!e)return"";let n=String(e).match(/^(\d{4})-(\d{2})-(\d{2})$/),t=n?new Date(Number(n[1]),Number(n[2])-1,Number(
n[3])):new Date(e);return Number.isNaN(t.getTime())?"":t.toLocaleDateString("en-GB",{day:"numeric",month:"short",year:"numeric"})}function je({ctx:e}){return a("div",{class:"page-meta"},a("span",{title:e.isEditor?"You can change the library and programs.":"You can read everything and try s\
ettings; only editors save them."},a(T,{name:e.isEditor?"pencil":"eye",size:12}),e.isEditor?"You can edit":"Read only"),e.libraryVersion?a("span",{class:"page-m\
eta-sep","aria-hidden":"true"},"·"):null,e.libraryVersion?a("span",{title:"The library version a build records"},"Library ",e.libraryVersion):null)}function to(e,n){let t=e.key,r=0;for(;n[t]&&n[t].based_on&&r++<10;)t=n[t].based_on;return t}function ro(e,n){let t=Sn(e,n),r=new Set(t.general.map(o=>o.key));return Object.
values(t.byComponent).forEach(o=>o.forEach(s=>r.add(s.key))),r.size}function ao({lib:e,program:n}){return a("div",{class:"meter","aria-hidden":"true"},e.phases.
flatMap((t,r)=>t.components.map((o,s)=>{let i=e.byKey.components[o],c=n.components[o],d=c&&c.enabled&&c.variant;return a("span",{class:"meter-seg"+(d?" on":"")+
(r&&!s?" gap":""),title:i.name+(d?": on":": off")})})))}function so({ctx:e,program:n,latest:t}){let{lib:r,records:o}=e,s=kn(r,n.key).length,i=(o.program_changes||
[]).filter(p=>p.program===n.key).length,c=Cn(n,r.byKey.programs),d=c.kind==="revision"?c.from:null,l=ro(r,n.key),u=ca(o,n.key),m=n.status!=="published",f=e.framed&&
e.linked===n.key;return a("article",{class:"program-card"+(t?" latest":"")+(f?" linked":"")},a("header",{class:"program-card-head"},a("div",null,a("div",{class:"\
program-card-titles"},a("h3",{class:"program-card-name"},n.name),a("span",{class:"version"},n.version)),a("div",{class:"program-card-sub"},f?a(ee,{tone:"success",
icon:"circle-check"},"This opportunity's program"):null,t?a(ee,{tone:"brand",icon:"sparkle"},"Latest"):null,a(ee,{tone:m?"info":"success"},m?"Draft":"Published"),
a("span",{class:"muted-sm"},c.label)))),a("div",{class:"program-card-meter"},a("div",{class:"meter-label"},a("strong",null,s)," of ",r.components.length," compo\
nents on"),a(ao,{lib:r,program:n})),a("dl",{class:"program-card-stats"},a("div",null,a("dt",null,"Still to decide"),a("dd",{class:l?"warn":""},l," open question",
l===1?"":"s")),a("div",null,a("dt",null,d?"Changes since "+d.version:"Changes"),a("dd",null,d?i:c.kind==="baseline"?"None, baseline":"None yet")),a("div",null,a(
"dt",null,"Last changed"),a("dd",null,u?ja(u):n.generated||"Not recorded"))),a("footer",{class:"program-card-foot"},e.framed&&!f&&e.isEditor?a(G,{variant:"prima\
ry",icon:"link",onClick:()=>e.useProgram(n)},"Use This Program"):null,a(G,{variant:e.framed?f?"primary":"secondary":t?"primary":"secondary",icon:"sliders-horizo\
ntal",onClick:()=>e.go("program",{program:n.key})},"Open Builder"),a(G,{variant:"ghost",icon:"file-text",onClick:()=>e.go("program",{program:n.key,view:"preview",
doc:"pdd"})},"Preview Docs")))}function oo({ctx:e,open:n,onClose:t,fromKey:r}){let{lib:o,records:s}=e,i=o.programs.slice().sort((O,w)=>(w.status!=="published")-
(O.status!=="published")||O.name.localeCompare(w.name)),[c,d]=R(""),[l,u]=R("v0.1"),[m,f]=R(r||i[0]&&i[0].key||""),[p,v]=R(null),[_,h]=R(null),[b,k]=R(null),y=c.
trim()?mt(s,c):"",z=i.map(O=>({value:O.key,label:O.name+" "+O.version,description:kn(o,O.key).length+" components on. "+(O.status==="published"?"Published basel\
ine.":"Latest draft.")})).concat([{value:"",label:"From scratch",description:"Only the always-on components switched on; you choose the rest. Lessons, scripts, \
criteria and wording follow from your choices."}]);async function M(){if(h(null),!c.trim()){h("Give the program a name.");return}let O;try{O=pa(e.G,s,o,{name:c,
version:l,fromKey:m||null})}catch(E){h(oe(E));return}v({done:0,total:O.steps.length});let w=0;try{if(await da(O.steps,e.createMany,{onProgress:(E,S)=>{w=E,v({done:E,
total:S})}}),e.framed){v(null),k({key:O.key,name:c.trim(),version:l});return}se(c.trim()+" is ready.","success"),e.go("program",{program:O.key})}catch(E){v(null),
h(va(E,w>0))}}return b?a(bt,{open:n,onClose:()=>e.go("program",{program:b.key}),title:"Program Created",width:"560px",footer:a(K,null,a(G,{variant:"ghost",onClick:()=>e.
go("program",{program:b.key})},"Just Open It"),a(G,{variant:"primary",icon:"link",onClick:()=>e.useProgram({key:b.key,name:b.name,version:b.version})},"Use It f\
or This Opportunity"))},a(_e,{tone:"success",title:b.name+" "+b.version+" is ready"},"Use it for this opportunity, then choose its components and settings. When\
 it is ready, Review and Build starts the build from it.")):a(bt,{open:n,onClose:p?()=>{}:t,title:"New Program",width:"640px",footer:a(K,null,a("span",{class:"m\
uted-sm"},m?"Copies every component, setting and wording of the program you start from.":"Starts with only the always-on components switched on."),a("div",{class:"\
row-gap"},a(G,{variant:"ghost",onClick:t,disabled:!!p},"Cancel"),a(G,{variant:"primary",icon:"plus",busy:!!p,onClick:M,disabled:!e.isEditor},p?`Creating ${p.done}\
 of ${p.total}`:"Create Program")))},e.isEditor?null:a(_e,{tone:"info",title:"Only editors create programs"},"You can read every program and try choices in the \
builder. Ask a workspace editor for the editor role on this app to save one."),a("div",{class:"form-grid"},a("label",{class:"field"},a("span",{class:"field-labe\
l"},"Program name"),a(le,{value:c,onCommit:d,onInput:O=>d(O.currentTarget.value),placeholder:"e.g. Northern Uganda pilot","data-autofocus":!0})),a("label",{class:"\
field field-narrow"},a("span",{class:"field-label"},"Version"),a(le,{value:l,onCommit:u,onInput:O=>u(O.currentTarget.value)}))),a("div",{class:"field"},a("span",
{class:"field-label",id:"start-from"},"Start from"),a(Tn,{label:"Start from",options:z,value:m,onChange:f,columns:2})),_?a(_e,{tone:"error"},_):null)}function Ra({
ctx:e}){let{lib:n,records:t}=e,[r,o]=R(!1),s=X(()=>{let f=n.byKey.programs,p={};return n.programs.forEach(v=>{let _=to(v,f);(p[_]=p[_]||[]).push(v)}),Object.keys(
p).map(v=>{let _=p[v].slice().sort((h,b)=>String(b.version).localeCompare(String(h.version),void 0,{numeric:!0}));return{key:v,name:(f[v]||_[0]).name,programs:_}}).
sort((v,_)=>v.name.localeCompare(_.name))},[n]),i=n.blocks.filter(f=>!f.revision_of&&!f.program).length,c=n.openQuestions.filter(f=>f.status!=="settled").length,
d=[["Components",n.components.length,"in "+n.phases.length+" phases"],["Ways to run them",n.variants.length,"across the components"],["Settings",n.choices.length,
"a program can set"],["Building blocks",i,"forms, lessons, scripts"]],l=e.libraryOwner,u=l?l+"'s":"the library's",m=e.framed&&e.isEditor;return a("main",{class:"\
page"},a("section",{class:"hero"},a("div",{class:"hero-text"},a("div",{class:"eyebrow"},l?l+" graduation library":"Graduation program library"),a("h1",{class:"h\
ero-title"},m?"Choose this opportunity's program":"Design a graduation program from proven parts"),a("p",{class:"hero-lede"},m?"Use one of the programs below, o\
r make a new one from "+u+" modules. Then switch its components on, pick how each one runs, and start the build: ACE builds the apps.":"Choose the components a \
program includes, how each one runs and its settings, from "+u+" tested modules. The library writes the design documents ACE builds the apps from."),a(je,{ctx:e}),
a("div",{class:"hero-actions"},a(G,{variant:"primary",size:"lg",icon:"plus",onClick:()=>o(!0)},"New Program"),a(G,{size:"lg",icon:"library",onClick:()=>e.go("li\
brary",{})},"Browse Library"))),m?null:a("dl",{class:"hero-stats"},d.map(([f,p,v])=>a("div",{class:"hero-stat"},a("dt",null,f),a("dd",null,p),a("span",null,v))))),
a("section",{class:"section"},a("div",{class:"section-head"},a("div",null,a("h2",{class:"section-title"},"Programs"),a("p",{class:"section-sub"},n.programs.length,
" programs in ",s.length," families. Each is a saved configuration of the library.")),c?a(G,{variant:"ghost",icon:"circle-help",onClick:()=>e.go("library",{tab:"\
questions"})},c," Open Questions"):null),s.map(f=>a("div",{class:"family",key:f.key},a("div",{class:"family-head"},a("h3",{class:"family-name"},f.name),a("span",
{class:"muted-sm"},f.programs.length," version",f.programs.length===1?"":"s")),a("div",{class:"program-grid"},f.programs.map((p,v)=>a(so,{ctx:e,program:p,latest:v===
0&&f.programs.length>1,key:p.key})))))),r?a(oo,{ctx:e,open:!0,onClose:()=>o(!1)}):null)}function io(e,n){let t=String(e).toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,60)||"section";if(n){let r=t,o=2;for(;n.has(r);)r=t+"-"+o++;
n.add(r),t=r}return t}function lo(e){let n=[],t="",r=e.trim().replace(/^\|/,"").replace(/\|$/,"");for(let o=0;o<r.length;o++){if(r[o]==="\\"&&r[o+1]==="|"){t+="\
|",o++;continue}if(r[o]==="|"){n.push(t.trim()),t="";continue}t+=r[o]}return n.push(t.trim()),n}function In(e){let n=String(e||"").replace(/\r\n/g,`
`).split(`
`),t=new Set,r=[],o=0,s=i=>/^\s*(?:[-*+] |\d+[.)] )/.test(i);for(;o<n.length;){let i=n[o];if(!i.trim()){o++;continue}let c=i.match(/^```(\w*)/);if(c){let u=[];for(o++;o<
n.length&&!/^```/.test(n[o]);)u.push(n[o++]);o++,r.push({type:"code",lang:c[1],text:u.join(`
`)});continue}let d=i.match(/^(#{1,6})\s+(.*)$/);if(d){let u=d[2].replace(/\s+#+\s*$/,"");r.push({type:"heading",level:d[1].length,text:u,id:io(u.replace(/[*_~`]/g,
""),t)}),o++;continue}if(/^(\*\s*\*\s*\*|-{3,}|_{3,})\s*$/.test(i)){r.push({type:"rule"}),o++;continue}if(/^\s*\|/.test(i)){let u=[];for(;o<n.length&&/^\s*\|/.test(
n[o]);)/^\s*\|(\s*:?-{2,}:?\s*\|)+\s*$/.test(n[o])||u.push(lo(n[o])),o++;r.push({type:"table",rows:u});continue}if(/^>/.test(i)){let u=[];for(;o<n.length&&/^>/.
test(n[o]);)u.push(n[o++].replace(/^>\s?/,""));r.push({type:"quote",children:In(u.join(`
`))});continue}if(s(i)){let u=/^\s*\d+[.)] /.test(i),m=[],f=i.match(/^\s*/)[0].length;for(;o<n.length&&(s(n[o])||/^\s{2,}\S/.test(n[o])&&m.length);){let p=n[o],
v=p.match(/^\s*/)[0].length;s(p)&&v<=f+1?m.push({text:p.replace(/^\s*(?:[-*+] |\d+[.)] )/,""),children:[]}):s(p)?m[m.length-1].children.push(p.replace(/^\s*(?:[-*+] |\d+[.)] )/,
"")):m[m.length-1].text+=" "+p.trim(),o++}r.push({type:"list",ordered:u,items:m});continue}let l=[i];for(o++;o<n.length&&n[o].trim()&&!/^(#{1,6}\s|```|\s*\||>)/.
test(n[o])&&!s(n[o]);)l.push(n[o++]);r.push({type:"para",text:l.join(`
`)})}return r}function Ba(e,n=3){return e.filter(t=>t.type==="heading"&&t.level<=n).map(t=>({id:t.id,level:t.level,text:t.text.replace(/[*_~`]/g,"")}))}var co=/(\[Removed: ~~[^~]+?~~\]|\*\*[^*]+?\*\*|~~[^~]+?~~|`[^`]+`|\[[^\]]+\]\([^)\s]+\)|\[[A-Z][A-Z0-9 —–-]{1,40}[A-Z]\]|\{\{[^}]+\}\}|(?<![\w*])\*[^*\s][^*]*?\*(?![\w*]))/g,
uo=/^(Changed|Added|Removed) (since\b|in\b)/,po=["What it does.","Who and when.","Records.","Gates.","Payment and verification.","Settings.","Shared sections in\
cluded.","Form content.","Off-platform.","Learn.","Indicators.","Open questions.","Curriculum.","Setup (off-platform, before launch).","Settings it reads.","Pra\
ctice question.","Assessment bank.","Read aloud:","Steps:","Goal:","Key messages:","Delivery:","Feedback:","Review note:"],fo=/^(To decide|Not set)$/;function mo(e){
if(e.length<=4&&!/\s/.test(e))return e;let n=e.toLowerCase();return n.charAt(0).toUpperCase()+n.slice(1)}var ho={FIXED:"fixed",ACE:"ace"};function vo(e,n){let t=e.
slice(1,-1),r=ho[t]||(/NOT YET|CONFIRM|RECONSTRUCTED|TO DO|TODO/.test(t)?"warn":"neutral");return a("span",{key:n,class:"md-tag md-tag-"+r,title:t},mo(t))}function go(e){
let n=String(e||"");for(let t of po){if(n===t||n==="**"+t+"**")return[t,""];if(n.startsWith(t+" "))return[t,n.slice(t.length+1)];if(n.startsWith("**"+t+"** "))return[
t,n.slice(t.length+5)]}return null}function fe(e,n=0){let t=String(e??"").split(co),r=[];return t.forEach((o,s)=>{if(!o)return;let i=n+"-"+s;if(o.startsWith("[R\
emoved: ~~")&&o.endsWith("~~]"))r.push(a("span",{key:i,class:"md-removed"},a("span",{class:"md-change md-change-removed"},"Removed"),a("del",null,fe(o.slice(12,
-3),i))));else if(o.startsWith("**")&&o.endsWith("**")&&o.length>4){let c=o.slice(2,-2);if(uo.test(c)){let d=c.split(" ")[0].toLowerCase(),l=c.replace(/:$/,"").
match(/^(\S+) (.*?)(?: \[([^\]]+)\])?$/);r.push(a("span",{key:i,class:"md-change-mark"},a("span",{class:"md-change md-change-"+d},l[1]),a("span",{class:"md-chan\
ge-note"},l[2]+(l[3]?" · "+l[3]:""))))}else r.push(a("strong",{key:i},fe(c,i)))}else if(/^\[[A-Z][A-Z0-9 —–-]{1,40}[A-Z]\]$/.test(o))r.push(vo(o,i));else if(o.
startsWith("~~")&&o.endsWith("~~"))r.push(a("del",{key:i},fe(o.slice(2,-2),i)));else if(o.startsWith("`")&&o.endsWith("`"))r.push(a("code",{key:i},o.slice(1,-1)));else if(o.
startsWith("{{")&&o.endsWith("}}"))r.push(a("span",{key:i,class:"md-token",title:"Filled in per program"},o.slice(2,-2)));else if(o.startsWith("[")){let c=o.match(
/^\[([^\]]+)\]\(([^)\s]+)\)$/),d=c&&/^https:\/\//.test(c[2]);r.push(d?a("a",{key:i,href:c[2],target:"_blank",rel:"noopener noreferrer"},c[1]):c?c[1]:o)}else o.startsWith(
"*")&&o.endsWith("*")&&o.length>2?r.push(a("em",{key:i},fe(o.slice(1,-1),i))):o.split(`
`).forEach((d,l)=>{l&&r.push(a("br",{key:i+"br"+l})),d&&r.push(d)})}),r}var Na=e=>/\*\*(Changed|Added|Removed) (since|in)\b|\[Removed: ~~/.test(e);function yo(e,n){
return fo.test(e)?a("span",{class:"md-pill"},e):fe(e,n)}function _o(e,n){let t=go(e),r=Na(e)?"md-changed":/^(\*\*)?ID:/.test(e)?"md-meta":void 0;return t?a("p",
{key:n,class:"md-lead"+(r?" "+r:"")},a("span",{class:"md-label"},t[0].replace(/[.:]$/,"")),t[1]?fe(t[1],n):null):a("p",{key:n,class:r},fe(e,n))}function Fa(e,n){
switch(e.type){case"heading":return a("h"+Math.min(e.level+1,6),{key:n,id:e.id,class:"md-h md-h"+e.level},fe(e.text,n));case"rule":return a("hr",{key:n});case"c\
ode":return a("pre",{key:n,class:"md-pre"},a("code",null,e.text));case"quote":return a("blockquote",{key:n},e.children.map(Fa));case"table":{let[t,...r]=e.rows;
return a("div",{key:n,class:"md-table-wrap"},a("table",{class:"md-table"},t?a("thead",null,a("tr",null,t.map((o,s)=>a("th",{key:s},fe(o,n+"-"+s))))):null,a("tbo\
dy",null,r.map((o,s)=>a("tr",{key:s},o.map((i,c)=>a("td",{key:c},yo(i,n+"-"+s+"-"+c))))))))}case"list":return a(e.ordered?"ol":"ul",{key:n,class:e.ordered?"md-s\
teps":void 0},e.items.map((t,r)=>a("li",{key:r,class:Na(t.text)?"md-changed":void 0},fe(t.text,n+"-"+r),t.children.length?a("ul",null,t.children.map((o,s)=>a("l\
i",{key:s},fe(o,n+"-"+r+"-"+s)))):null)));default:return _o(e.text,n)}}function Ae({blocks:e,text:n,class:t}){let r=e||In(n);return a("div",{class:"md "+(t||"")},
r.map(Fa))}var Pe={find:"p-find",support:"p-support",track:"p-track",oversee:"p-oversee"},Ha=["NGN","USD","UGX","KES","ETB","GHS","TZS","RWF"];function St({ctx:e,program:n}){
if(!e.framed||!e.linked||e.linked===n.key)return null;let t=e.lib.byKey.programs[e.linked];return a("div",{class:"page-band"},a("div",{class:"band-note band-not\
e-action"},a(T,{name:"info",size:14}),a("span",null,"This opportunity builds ",t?t.name+" "+t.version:"another program",". You are looking at ",n.name," ",n.version,
"."),e.isEditor?a(G,{size:"sm",icon:"link",onClick:()=>e.useProgram(n)},"Use This Program Instead"):null))}var kt=null;function bo(e){return kt??!!(e&&e.params&&
e.params.details==="1")}function wo(e){kt=e}var qa={"community-entry":"Learn each community before household work.","household-id":"Find the households to asses\
s.",eligibility:"Score and rank household poverty.",validation:"Check the list with the community.",enrollment:"Enroll each eligible woman who agrees.",onboarding:"\
ID, phone and account before money.",consumption:"Regular cash so households can eat.",savings:"Groups that run their own savings.","business-groups":"Small gro\
ups run a business together.",livelihood:"Plan the livelihood the grant funds.",sessions:"Record each weekly group meeting.","asset-transfer":"Send the grant an\
d confirm it arrived.",coaching:"Home visits to coach each woman.",monitoring:"Follow how her livelihood is going.",outcomes:"Measure change with repeated surve\
ys.",graduation:"Decide graduation against the criteria.",supervision:"Supervisors observe and support coaches.",escalation:"Raise concerns and refer for help.",
learn:"Teach each role before it starts."};function ko(e){if(qa[e.key])return qa[e.key];let n=String(e.purpose||"").split(/\s+/).filter(Boolean);return n.length<=
8?n.join(" "):n.slice(0,8).join(" ").replace(/[,;:]$/,"")+"…"}var Ct="Ready to build. Anything left on default is listed for you to confirm.",jn="Generated fr\
om your choices. This is what ACE builds from.";function Rn({ctx:e,program:n,view:t,details:r,onDetails:o}){let s=Cn(n,e.lib.byKey.programs),i=e.saveState,c=null;
return e.isEditor?i.error?c=a("span",{class:"save-state error"},a(T,{name:"circle-alert",size:14}),"Not saved"):i.pending||i.saving?c=a("span",{class:"save-stat\
e"},a(T,{name:"loader-circle",size:14,class:"spin"}),"Saving"):i.savedAt&&(c=a("span",{class:"save-state ok"},a(T,{name:"circle-check",size:14}),"All changes sa\
ved")):c=a("span",{class:"save-state",title:"Only editors save changes"},a(T,{name:"eye",size:14}),"Exploring, not saved"),a("div",{class:"program-header"},a("d\
iv",{class:"program-header-inner"},a("div",{class:"program-header-left"},a("nav",{class:"crumbs","aria-label":"Breadcrumb"},a("a",{href:"#",onClick:d=>{d.preventDefault(),
e.go("programs",{})}},"Programs"),a(T,{name:"chevron-right",size:14}),a("span",{"aria-current":"page"},n.name," ",n.version)),a("div",{class:"program-title-row"},
a("h1",{class:"program-title"},n.name),a("span",{class:"version version-lg"},n.version),a(ee,{tone:n.status==="published"?"success":"info"},n.status==="publishe\
d"?"Published":"Draft"),s.kind!=="baseline"?a("span",{class:"muted-sm hide-narrow"},s.label):null),a(je,{ctx:e})),a("div",{class:"program-header-right"},c,o?a("\
label",{class:"details-toggle",title:"Show every setting, open question and note on each component"},a(Pn,{checked:!!r,label:"Show details",onChange:o}),a("span",
null,"Show Details")):null,a(Ke,{label:"View",value:t,onChange:d=>e.setParams(Object.assign({},e.params,{view:d==="build"?"":d,doc:d==="preview"?e.params.doc||"\
summary":"",build:""})),options:[{value:"build",label:"Design",icon:"sliders-horizontal"},{value:"preview",label:a(K,null,"Documents",a("span",{class:"seg-extra"},
" (generated)")),icon:"file-text",title:jn}]}))))}function xo({ctx:e,choice:n,entry:t,onValue:r,disabled:o}){let s=t?t.value:null,i="c-"+n.key.replace(/[^a-zA-Z0-9]/g,
"-"),c=(n.options||[]).map(l=>({value:l.value,label:l.label})),d=t&&t.text&&s==null?String(t.text):"Default";switch(n.kind){case"yes_no":return a(Ke,{label:n.label,
value:s===!0?!0:s===!1?!1:null,disabled:o,size:"sm",options:c.length?c:[{value:!0,label:"Yes"},{value:!1,label:"No"}],onChange:r});case"single_select":return c.
length<=3&&c.every(l=>String(l.label).length<=18)?a(Ke,{label:n.label,value:s,options:c,onChange:r,disabled:o,size:"sm"}):a(zn,{id:i,value:s,options:c,placeholder:d,
onChange:l=>r(l===""?null:l),disabled:o,ariaLabel:n.label});case"multi_select":return a(Ta,{label:n.label,options:c,values:Array.isArray(s)?s:[],onChange:r,disabled:o});case"\
number":{let l=u=>u===""||u==null?null:Number(u);if(n.range){let u=s&&typeof s=="object"?s:{};return a("div",{class:"range-inputs"},a(le,{type:"number",ariaLabel:n.
label+" from",value:u.min,min:n.min,max:n.max,placeholder:"Default",disabled:o,suffix:n.unit,onCommit:m=>r(l(m)==null&&u.max==null?null:{min:l(m),max:u.max==null?
null:u.max})}),a("span",{class:"range-sep"},"to"),a(le,{type:"number",ariaLabel:n.label+" to",value:u.max,min:n.min,max:n.max,placeholder:"Default",disabled:o,suffix:n.
unit,onCommit:m=>r(l(m)==null&&u.min==null?null:{min:u.min==null?null:u.min,max:l(m)})}))}return a(le,{id:i,type:"number",value:typeof s=="number"?s:"",min:n.min,
max:n.max,suffix:n.unit,placeholder:d,disabled:o,ariaLabel:n.label,onCommit:u=>r(l(u)),class:"input-num"})}case"money":{let l=s&&typeof s=="object"?s:{},u=l.currency||
n.currency||"NGN";return a("div",{class:"money-inputs"},a("div",{class:"select select-sm"},a("select",{"aria-label":n.label+" currency",value:u,disabled:o,onChange:m=>r(
l.amount==null?null:{amount:l.amount,currency:m.currentTarget.value})},Ha.concat(Ha.indexOf(u)<0?[u]:[]).map(m=>a("option",{value:m},m))),a(T,{name:"chevron-dow\
n",size:14,class:"select-caret"})),a(le,{id:i,type:"number",value:l.amount,placeholder:"Default",disabled:o,ariaLabel:n.label+" amount",onCommit:m=>r(m===""?null:
{amount:Number(m),currency:u})}))}default:return a(le,{id:i,value:typeof s=="string"?s:t&&t.text||"",multiline:String(t&&t.text||"").length>60,placeholder:"Defa\
ult",disabled:o,ariaLabel:n.label,onCommit:l=>r(l.trim()?l:null)})}}function Ua({ctx:e,program:n,choice:t,variant:r,entry:o,onValue:s,details:i}){let c=ta(e.G,t,
o,n),d=o&&o.value==null&&o.text,l=ct(c),u=!!(o&&c&&t.kind!=="text"&&!d),m=u&&ra(c,e.G.pgFormatValue(t,o.value));return a("div",{class:"choice"+(o?" set":""),title:u?
"Prints as: "+c:void 0},a("div",{class:"choice-head"},a("label",{class:"choice-label",for:"c-"+t.key.replace(/[^a-zA-Z0-9]/g,"-")},t.label),a(de,{info:Aa(t,r)}),
l?a(ee,{tone:"neutral"},"Placeholder"):null,o?null:a("span",{class:"choice-default",title:"Left on default: ACE fills it in and lists it for you to confirm"},"D\
efault"),t.only_if_set?a(ee,{tone:"neutral",title:"Printed in the design doc only when this program sets it"},"Optional"):null),a(xo,{ctx:e,choice:t,entry:o,onValue:s}),
d&&i?a("div",{class:"choice-note"},a(T,{name:"info",size:13}),'The source words it as "',o.text,'". Pick a value to replace those words.'):null,u&&i?a("div",{class:"\
choice-prints"+(m?" show":"")},'Prints as: "',c,'"'):null,i&&t.kind==="text"&&t.typing_note?a("div",{class:"choice-help"},t.typing_note):null,i&&(t.kind==="numb\
er"||t.kind==="money")&&t.allowed_values&&!/^an? (range|number|amount)\.?$/i.test(t.allowed_values.trim())?a("div",{class:"choice-help"},"Allowed: ",t.allowed_values):
null)}function Va(e){return String(e||"").replace(/\[Removed: ~~[^~]*~~\]|~~[^~]*~~/g,"").replace(/\*\*[^*]+\*\*\s*/g,"").replace(/\s{2,}/g," ").trim()}var $a="\
Where Smallholder Seasonal and Kaduna-adjacent word a thing differently (scripts, some form wording, section 5), the library uses the wording that matches the f\
ocus.";function So({ctx:e,program:n,details:t}){let{lib:r,G:o,records:s}=e,i=n.components["community-entry"]||{program:n.key,component:"community-entry",enabled:!0,
variant:"community-entry.walk",values:{}},c=r.byKey.choices[Mn],d=i.values&&i.values[Mn]?i.values[Mn].value:null,l=wa(o,s,n.key),u=ht(s),m=u.find(y=>y.focus===l),
f=["sessions","coaching"].some(y=>n.components[y]&&n.components[y].enabled),p=n.curriculum||"",v=y=>{let z=c&&(c.options||[]).find(M=>M.value===y);return z?z.label:
"Farming"},_=y=>e.updateProgramComponent(Object.assign({},i,{program:n.key,component:"community-entry",values:wn(o,i.values,c,y)})),h=u.map(y=>({value:y.value,label:y.
label})).concat([{value:"none",label:"No coaching curriculum"}]),b="The session guides group sessions and home visits follow. Default: the one that matches the \
focus."+(f?"":" Needs Group sessions or Individual coaching."),k=y=>t?a("div",{class:"choice-help"},y):null;return a("section",{class:"phase",id:"phase-settings",
"aria-labelledby":"phase-title-settings"},a("header",{class:"phase-head"},a("span",{class:"phase-num phase-num-lg p-settings"},a(T,{name:"sliders-horizontal",size:16})),
a("div",null,a("h2",{class:"phase-title",id:"phase-title-settings"},"Program Settings"),t?a("p",{class:"phase-desc"},"What the program calls its roles and group\
s, its focus, and the coaching curriculum. The documents use them throughout."):null)),a("article",{class:"comp-card on settings-card"},a("div",{class:"settings\
-row"+(t?" settings-row-details":"")},a("div",{class:"mini-field",title:"The name every form, lesson and message uses for the coach role, for example Coach or M\
entor."},a("div",{class:"mini-label-row"},a("label",{class:"mini-label",for:"ps-coach"},"Coach Role"),a(de,{info:Xe.coach})),a(le,{id:"ps-coach",value:n.coach_display_name||
"",placeholder:"Coach",ariaLabel:"Coach role shown as",onCommit:y=>e.updateProgram(n.key,{coach_display_name:y.trim()||"Coach"})}),k("The name every form, lesso\
n and message uses for the coach role, for example Coach or Mentor.")),a("div",{class:"mini-field",title:"What the app calls a savings group, for example farmer\
 group or Business Savings Group."},a("div",{class:"mini-label-row"},a("label",{class:"mini-label",for:"ps-group"},"Group Name"),a(de,{info:Xe.group})),a(le,{id:"\
ps-group",value:n.group_display_name||"",placeholder:"Default",ariaLabel:"Savings group shown as",onCommit:y=>e.updateProgram(n.key,{group_display_name:y.trim()})}),
k("What the app calls a savings group, for example farmer group or Business Savings Group.")),a("div",{class:"mini-field",title:$a},a("div",{class:"mini-label-r\
ow"},a("label",{class:"mini-label",for:"ps-focus"},"Focus"),a(de,{info:Xe.focus})),c?a(zn,{id:"ps-focus",ariaLabel:"Focus",value:d,placeholder:"Default: "+v(l),
options:(c.options||[]).map(y=>({value:y.value,label:y.label})),onChange:y=>_(y||null)}):null,k($a+" The same setting as the walk's Focus.")),a("div",{class:"mi\
ni-field",title:b},a("div",{class:"mini-label-row"},a("label",{class:"mini-label",for:"ps-curriculum"},"Curriculum"),a(de,{info:Xe.curriculum})),a(zn,{id:"ps-cu\
rriculum",ariaLabel:"Coaching curriculum",value:p,placeholder:"Default"+(m?": "+m.label:""),options:h,onChange:y=>e.updateProgram(n.key,xa(s,y))}),k(b)))))}function Ga({
ctx:e,program:n,variantKey:t}){let{G:r,records:o}=e,s=Ea(r,o,n.key,t);if(!s.length)return null;let i=Sa(o,n.key,"criteria"),c=u=>e.replaceProgramRows(n.key,"cri\
teria",Ma(n.key,u)),d=(u,m)=>c(s.map((f,p)=>p===u?Object.assign({},f,m):f)),l=s.filter(u=>u.included).length;return a("div",{class:"comp-section"},a("div",{class:"\
comp-section-label"},"Graduation Criteria ",a("span",{class:"muted-sm"},l," of ",s.length," apply",i?"":", the library's list for this option")),a("ul",{class:"\
criteria-list"},s.map((u,m)=>a("li",{class:"criterion"+(u.included?"":" off"),key:u.key},a("label",{class:"criterion-check"},a("input",{type:"checkbox",checked:u.
included,onChange:f=>d(m,{included:f.currentTarget.checked})}),a("span",{class:"criterion-text"},Va(u.label).replace(/\s*\(required\)|\s*\(only alone\)/gi,""))),
u.included?a("div",{class:"criterion-dials"},a(Ke,{label:"Criterion "+(m+1)+": required",size:"sm",value:!!u.requiredNow,options:[{value:!0,label:"Required"},{value:!1,
label:"Counts toward the rule"}],onChange:f=>d(m,{requiredNow:f})}),u.thresholds.map((f,p)=>a(le,{key:f,ariaLabel:"Threshold: "+f.replace(/[{}]/g,""),value:u.values[p]||
"",placeholder:f.replace(/^\{criterion /,"Threshold: ").replace(/\}$/,"")+" (set after baseline)",onCommit:v=>{let _=u.values.slice();_[p]=v,d(m,{values:_})},class:"\
criterion-threshold"}))):null))),a("div",{class:"choice-help"},"How many must be met is the Rule setting above. A threshold left empty stays a placeholder for A\
CE to flag."))}function Co({ctx:e,program:n,details:t}){let{G:r,records:o}=e,[s,i]=R(!1),c=Je(r,o,n.key,"specifics");if(!c.length)return null;let d=c.filter(u=>!gt(
u)),l=a("div",{class:"settings-grid"},c.map(u=>{let m=gt(u),f=Va(u.value);return a("div",{class:"choice set"+(m?" choice-generated":""),key:u.item},a("div",{class:"\
choice-head"},a("span",{class:"choice-label"},u.item),!m&&ct(f)?a(ee,{tone:"neutral"},"Placeholder"):null),m?a("div",{class:"choice-help"},"From Program Setting\
s."):a(le,{ariaLabel:u.item,value:f,multiline:f.length>60,onCommit:p=>e.replaceProgramRows(n.key,"specifics",Oa(r,o,n.key,u.item,p.trim()))}))}));return a("sect\
ion",{class:"phase",id:"phase-specifics","aria-labelledby":"phase-title-specifics"},a("header",{class:"phase-head"},a("span",{class:"phase-num phase-num-lg p-se\
ttings"},a(T,{name:"file-text",size:16})),a("div",null,a("h2",{class:"phase-title",id:"phase-title-specifics"},"Program Specifics"),t?a("p",{class:"phase-desc"},
"What the design doc lists as this program's specifics and placeholders. Set what you know; anything left as a placeholder is flagged for ACE, never filled in."):
null)),t?a("article",{class:"comp-card on settings-card"},l):a("article",{class:"comp-card on comp-row comp-row-solo"},a(Za,{open:s,onToggle:()=>i(!s),label:"Ad\
just specifics (optional)",count:W(d.length,"item")+" · defaults are fine",id:"adj-specifics"},l)))}function Za({open:e,onToggle:n,label:t,count:r,id:o,children:s}){
return a("div",{class:"adjust"+(e?" open":"")},a("button",{type:"button",class:"adjust-btn","aria-expanded":e?"true":"false","aria-controls":o,onClick:n},a(T,{name:e?
"chevron-down":"chevron-right",size:14}),a("span",{class:"adjust-label"},t),r?a("span",{class:"adjust-count"},r):null),e?a("div",{class:"adjust-body",id:o},s):null)}
var xt="Rebuilt from Sophie Feintuch's emails; confirm the wording with her.";function Eo({ctx:e,program:n,component:t,questions:r,toConfirm:o,changes:s,baseVersion:i,
section:c,onClose:d}){return ie(()=>{if(!c)return;let l=document.getElementById("cd-"+c);l&&l.scrollIntoView({block:"start"})},[c]),a(en,{open:!0,onClose:d,width:"\
min(640px, 94vw)",title:t?t.name:"Across the program",subtitle:a(K,null,a(T,{name:t?t.icon:"circle-help",size:14}),n.name," ",n.version)},r.length?a("section",{
class:"detail-section",id:"cd-questions"},a("div",{class:"detail-label"},W(r.length,"open question")),a("ul",{class:"plain-list"},r.map(l=>a("li",{class:"plain-\
item",key:l.key},a("div",{class:"plain-title"},l.title.replace(/[:\s]+$/,"")),a(Ae,{text:l.body}),a("div",{class:"ref"},"Reference ",l.key))))):null,o.length?a(
"section",{class:"detail-section",id:"cd-confirm"},a("div",{class:"detail-label"},"Wording to confirm"),a("p",{class:"muted-sm"},xt),a("ul",{class:"plain-list"},
o.map(l=>a("li",{class:"plain-item",key:l.key},a("div",{class:"plain-title"},l.title),l.summary?a("p",{class:"muted"},l.summary):null,a("div",{class:"ref"},"Ref\
erence ",l.key))))):null,s.length?a("section",{class:"detail-section",id:"cd-changes"},a("div",{class:"detail-label"},W(s.length,"change")," since ",i),a("ul",{
class:"change-list"},s.map(l=>a("li",{class:"change",key:l.delta_id},a("div",{class:"change-head"},a("span",{class:"md-change md-change-"+(l.change==="add"?"add\
ed":l.change==="remove"?"removed":"changed")},l.change==="add"?"Added":l.change==="remove"?"Removed":"Changed"),l.result==="reconstructed"?a(ee,{tone:"neutral",
title:xt},"To confirm"):null,l.result==="skipped"?a(ee,{tone:"error"},"Not applied"):null),a("div",{class:"change-target"},l.target),l.after?a("p",{class:"chang\
e-after"},l.after):null,l.result==="skipped"&&l.reason?a("p",{class:"change-reason"},"Why not: ",l.reason):null,a("div",{class:"change-source"},a(T,{name:"histo\
ry",size:12}),l.source),a("div",{class:"ref"},"Reference ",l.delta_id))))):null)}function Mo({ctx:e,component:n,pc:t,onPick:r}){let{lib:o}=e,s=o.byKey.variants[t.
variant];if(!s)return null;let i=On(s),c=n.variants.filter(u=>u!==t.variant).map(u=>o.byKey.variants[u]).filter(Boolean),d=Object.assign({},i,{title:"How it run\
s: "+s.name,lines:i.lines.concat(c.length?["Other ways: "+Ye(c.map(u=>u.name))+". Show Details compares them."]:[])}),l=a(de,{info:d,label:n.name+": how it runs"});
return n.variants.length<2?a("span",{class:"variant-wrap"},a("span",{class:"variant-chip static",title:"How it runs: "+s.name+(s.when_to_choose?". "+s.when_to_choose:
"")},s.name),l):a("span",{class:"variant-wrap"},a("span",{class:"variant-chip",title:"How it runs"+(s.when_to_choose?": "+s.when_to_choose:"")},a("select",{"ari\
a-label":n.name+": how it runs",value:t.variant,onChange:u=>r(u.currentTarget.value)},n.variants.map(u=>a("option",{value:u},o.byKey.variants[u].name))),a(T,{name:"\
chevron-down",size:13,class:"variant-caret"})),l)}function Wa(e,n){return e?n?n>=e?W(e,"setting")+" · all chosen":W(e,"setting")+" · "+n+" chosen, the rest de\
fault":W(e,"setting")+" · defaults":""}function Oo({ctx:e,program:n,component:t,changes:r,questions:o,reconstructed:s,baseVersion:i,onDetails:c,details:d}){let{
lib:l,G:u}=e,m=n.components[t.key]||{program:n.key,component:t.key,enabled:!!t.required,variant:t.variants[0]||"",values:{}},f=!!(m.enabled&&m.variant),p=l.byKey.
variants[m.variant],[v,_]=R(!1),h=p?p.choices.map(w=>l.byKey.choices[w]):[],b=h.filter(w=>m.values[w.key]).length,k=!!t.required,y=w=>e.updateProgramComponent(Object.
assign({},w,{program:n.key,component:t.key})),[z,M]=R(!1),O=[];if(o.length&&O.push(a("button",{type:"button",class:"flag flag-q",onClick:()=>c("questions")},a(T,
{name:"circle-help",size:12}),W(o.length,"open question"))),s.length&&O.push(a("button",{type:"button",class:"flag",title:xt,onClick:()=>c("confirm")},a(T,{name:"\
clock",size:12}),"To confirm")),r.length&&O.push(a("button",{type:"button",class:"flag flag-c",onClick:()=>c("changes")},a(T,{name:"git-compare",size:12}),W(r.length,
"change")," since ",i)),!d){let w=t.key==="graduation"&&m.variant,E=f&&(h.length||w||O.length),S=t.purpose+(k&&t.required_basis?" Always on: "+t.required_basis:
"");return a("article",{class:"comp-card comp-row"+(f?" on":" off"),id:"comp-"+t.key},a("div",{class:"row-main"},a("span",{class:"comp-icon comp-icon-sm "+Pe[t.
phase]},a(T,{name:t.icon,size:16})),a("div",{class:"row-titles",title:S},a("h3",{class:"row-name"},t.name,k?a(T,{name:"lock",size:12,class:"row-lock",label:"Alw\
ays on"}):null,a(de,{info:yt(t)})),a("p",{class:"row-purpose"},ko(t))),f?a(Mo,{ctx:e,component:t,pc:m,onPick:C=>y(pt(m,C))}):a("span",{class:"row-off"},"Off"),a(
Pn,{checked:f,locked:k,disabled:k,label:(f?"Switch off ":"Switch on ")+t.name,onChange:C=>y(ut(m,C,t))})),E?a(Za,{open:z,onToggle:()=>M(!z),id:"adj-"+t.key,label:h.
length||w?"Adjust settings (optional)":"Notes (optional)",count:h.length?Wa(h.length,b):w?"criteria · defaults":""},w?a(Ga,{ctx:e,program:n,variantKey:m.variant}):
null,h.length?a("div",{class:"choice-grid"},h.map(C=>a(Ua,{key:C.key,ctx:e,program:n,choice:C,variant:p,entry:m.values[C.key],onValue:j=>y(Object.assign({},m,{values:wn(
u,m.values,C,j)}))}))):null,O.length?a("div",{class:"comp-flags"},O):null):null)}return a("article",{class:"comp-card"+(f?" on":" off"),id:"comp-"+t.key},a("hea\
der",{class:"comp-head"},a("span",{class:"comp-icon "+Pe[t.phase]},a(T,{name:t.icon,size:20})),a("div",{class:"comp-titles"},a("div",{class:"comp-name-row"},a("\
h3",{class:"comp-name"},t.name),a(de,{info:yt(t)}),k?a(ee,{tone:"neutral",icon:"lock"},"Always on"):null),a("p",{class:"comp-purpose"},t.purpose),v?a("p",{class:"\
comp-why"},t.required_basis):null),a("div",{class:"comp-switch"},a(Pn,{checked:f,locked:k,disabled:k,label:(f?"Switch off ":"Switch on ")+t.name,onChange:w=>y(ut(
m,w,t))}),a("span",{class:"comp-switch-label"},k?"Required":f?"On":"Off"))),f?a("div",{class:"comp-body"},t.variants.length>1?a("div",{class:"comp-section"},a("\
div",{class:"comp-section-label"},"How it runs"),a(Tn,{label:t.name+": how it runs",value:m.variant,columns:t.variants.length>2?2:t.variants.length,onChange:w=>y(
pt(m,w)),options:t.variants.map(w=>{let E=l.byKey.variants[w],S=E.adds||{},C=[];return(S.forms||[]).length&&C.push(W(S.forms.length,"form")),(S.lessons||[]).length&&
C.push(W(S.lessons.length,"lesson")),(S.roles||[]).length&&C.push(S.roles.join(", ")),{value:w,label:E.name,description:E.when_to_choose,meta:C.join(" · "),info:a(
de,{info:On(E),label:E.name+" (how it runs)"}),badge:/named only/.test(E.status)?a(ee,{tone:"neutral",title:"No design document specifies it yet"},"Not yet spec\
ified"):null}})})):p?a("div",{class:"comp-variant-single"},a("span",{class:"comp-section-label"},"How it runs"),a("span",{class:"comp-variant-name"},p.name),a(de,
{info:On(p),label:p.name+" (how it runs)"})):null,t.key==="graduation"&&m.variant?a(Ga,{ctx:e,program:n,variantKey:m.variant}):null,h.length?a("div",{class:"com\
p-section"},a("div",{class:"comp-section-label"},"Settings ",a("span",{class:"muted-sm"},Wa(h.length,b))),a("div",{class:"choice-grid"},h.map(w=>a(Ua,{key:w.key,
ctx:e,program:n,choice:w,variant:p,entry:m.values[w.key],details:!0,onValue:E=>y(Object.assign({},m,{values:wn(u,m.values,w,E)}))})))):null):a("div",{class:"com\
p-off-note"},p?a(K,null,"Not in this program. Switching it on brings back ",a("strong",null,p.name),Object.keys(m.values||{}).length?" with its settings":"","."):
"Not in this program."),O.length||t.required_basis?a("footer",{class:"comp-foot"},a("div",{class:"comp-flags"},O),t.required_basis?a("button",{type:"button",class:"\
link-btn","aria-expanded":v?"true":"false",onClick:()=>_(!v)},k?"Why is it always on?":"Can it be switched off?"):null):null)}function Ao({ctx:e,program:n,stats:t,
generalQuestions:r,onGeneral:o,details:s}){let[i,c]=R(!1),d=[{icon:"file-text",label:"Design doc",sub:"Every setting, with the changes marked"},{icon:"package",
label:"Deliver app",sub:W(t.forms.length,"form")+" for "+W(t.roles.length,"role")},{icon:"graduation-cap",label:"Learn app",sub:W(t.lessons.length,"lesson")}],l=[
["Components",t.componentsOn+"/"+t.componentsTotal,"layers"],["Forms",t.forms.length,"clipboard-list"],["Learn lessons",t.lessons.length,"book-open"],["Roles",t.
roles.length,"users"]].concat(s?[["Payment units",t.payments,"wallet"],["On default",t.unsetChoices,"circle-dot"]]:[]),u=t.roles.map(m=>m.charAt(0).toUpperCase()+
m.slice(1));return a("aside",{class:"rail","aria-label":"Your Program"},a("div",{class:"rail-card"},a("div",{class:"rail-scroll"},a("div",{class:"rail-head"},a(
"div",{class:"rail-eyebrow"},"Your Program"),a("div",{class:"rail-title"},n.name," ",a("span",{class:"version"},n.version))),a("dl",{class:"rail-stats"},l.map(([
m,f,p])=>a("div",{class:"rail-stat",title:m==="Roles"?u.join(", "):void 0},a("dt",null,a(T,{name:p,size:13}),m),a("dd",null,f)))),a("p",{class:"rail-calm"},a(T,
{name:"circle-check",size:15}),a("span",null,Ct)),s&&u.length?a("p",{class:"rail-roles"},a("span",{class:"rail-roles-k"},"Roles"),u.join(", ")):null,s?a("div",{
class:"rail-section"},a("div",{class:"rail-section-title"},"The build will produce"),a("ul",{class:"produce"},d.map(m=>a("li",null,a("span",{class:"produce-icon"},
a(T,{name:m.icon,size:15})),a("span",{class:"produce-text"},a("span",{class:"produce-label"},m.label),a("span",{class:"produce-sub"},m.sub))))),a("button",{type:"\
button",class:"link-btn","aria-expanded":i?"true":"false",onClick:()=>c(!i)},i?"Hide the forms":"Show the "+W(t.forms.length,"form")),i?a("ul",{class:"rail-form\
s"},t.forms.map(m=>a("li",null,m))):null):null,s&&r.length?a("button",{type:"button",class:"flag flag-q rail-flag",onClick:o},a(T,{name:"circle-help",size:12}),
W(r.length,"open question")," about the whole program"):null),a("div",{class:"rail-actions"},a(G,{variant:"primary",size:"lg",icon:"file-text",class:"w-full",onClick:()=>e.
setParams({program:n.key,view:"preview",doc:"summary",build:"1"})},"Review and Build"),a("p",{class:"rail-hint"},"Opens the generated documents (also under Docu\
ments, top right). ",jn))))}function Po({lib:e,program:n,details:t}){let[r,o]=R(e.phases[0]&&e.phases[0].key);ie(()=>{let i=e.phases.map(d=>document.getElementById(
"phase-"+d.key)).filter(Boolean);if(!("IntersectionObserver"in window)||!i.length)return;let c=new IntersectionObserver(d=>{let l=d.filter(u=>u.isIntersecting).
sort((u,m)=>u.boundingClientRect.top-m.boundingClientRect.top);l[0]&&o(l[0].target.id.replace("phase-",""))},{rootMargin:"-80px 0px -60% 0px"});return i.forEach(
d=>c.observe(d)),()=>c.disconnect()},[e]);let s=i=>{let c=document.getElementById(i);c&&c.scrollIntoView({behavior:"smooth",block:"start"})};return a("nav",{class:"\
phase-nav","aria-label":"Phases"},a("div",{class:"phase-nav-title"},"Phases"),a("ol",null,e.phases.map((i,c)=>{let d=i.components.map(u=>e.byKey.components[u]),
l=d.filter(u=>n.components[u.key]&&n.components[u.key].enabled&&n.components[u.key].variant).length;return a("li",{class:r===i.key?"on":""},a("a",{href:"#phase-"+
i.key,onClick:u=>{u.preventDefault(),s("phase-"+i.key)}},a("span",{class:"phase-num "+Pe[i.key]},c+1),a("span",{class:"phase-nav-name"},i.name),a("span",{class:"\
phase-nav-count"},l,"/",d.length)),t&&r===i.key?a("ul",{class:"phase-nav-comps"},d.map(u=>{let m=n.components[u.key],f=m&&m.enabled&&m.variant;return a("li",null,
a("a",{href:"#comp-"+u.key,class:f?"":"off",onClick:p=>{p.preventDefault(),s("comp-"+u.key)}},a("span",{class:"dot"+(f?" on":"")}),u.name))})):null)})))}function Et(e){
let{lib:n,params:t}=e;return t.program&&n.byKey.programs[t.program]?n.byKey.programs[t.program]:n.programs.find(r=>r.status!=="published")||n.programs[0]}function Ya({
ctx:e}){let{lib:n,records:t}=e,r=Et(e),o=r?r.key:"",[s,i]=R(null),[c,d]=R(()=>bo(e)),l=b=>{wo(b),d(b)},u=X(()=>o?xn(e.G,n,t,o):null,[n,t,o]),m=X(()=>sa(n,t,o),[
n,t,o]),f=X(()=>Sn(n,o),[n,o]),p=X(()=>oa(n,o),[n,o]);if(!r)return a("main",{class:"page"},a(Dn,{icon:"layers",title:"No programs yet"},"Create one from the Pro\
grams page."));let v=r.based_on?n.byKey.programs[r.based_on]:null,_=v?v.version:"",h=s?s.component?{component:n.byKey.components[s.component],questions:f.byComponent[s.
component]||[],toConfirm:p[s.component]||[],changes:m.byComponent[s.component]||[]}:{component:null,questions:f.general,toConfirm:[],changes:[]}:null;return a("\
div",{class:"builder"},a(Rn,{ctx:e,program:r,view:"build",details:c,onDetails:l}),a(St,{ctx:e,program:r}),e.isEditor?null:a("div",{class:"page-band"},a("div",{class:"\
band-note"},a(T,{name:"eye",size:14}),"You are exploring: switch components and try settings; only editors save them.")),a("div",{class:"builder-grid"+(c?"":" b\
uilder-simple")},a(Po,{lib:n,program:r,details:c}),a("div",{class:"builder-main"},a(So,{ctx:e,program:r,details:c}),n.phases.map((b,k)=>a("section",{class:"phas\
e",id:"phase-"+b.key,"aria-labelledby":"phase-title-"+b.key},a("header",{class:"phase-head"},a("span",{class:"phase-num phase-num-lg "+Pe[b.key]},k+1),a("div",{
title:c?void 0:b.description},a("h2",{class:"phase-title",id:"phase-title-"+b.key},b.name),c?a("p",{class:"phase-desc"},b.description):null)),a("div",{class:"co\
mp-list"},b.components.map(y=>{let z=n.byKey.components[y];return a(Oo,{key:y,ctx:e,program:r,component:z,baseVersion:_,changes:m.byComponent[y]||[],questions:f.
byComponent[y]||[],reconstructed:p[y]||[],onDetails:M=>i({component:y,section:M}),details:c})})))),a(Co,{ctx:e,program:r,details:c})),a(Ao,{ctx:e,program:r,stats:u,
details:c,generalQuestions:f.general,onGeneral:()=>i({component:null,section:"questions"})})),h?a(Eo,{ctx:e,program:r,component:h.component,questions:h.questions,
toConfirm:h.toConfirm,changes:h.changes,baseVersion:_,section:s.section,onClose:()=>i(null)}):null)}var re=Uint8Array,ce=Uint16Array,zt=Int32Array,Lt=new re([0,0,0,0,0,0,0,0,1,1,1,1,2,2,2,2,3,3,3,3,4,4,4,4,5,5,5,5,0,0,0,0]),Dt=new re([0,0,0,0,1,1,2,2,3,3,4,4,5,
5,6,6,7,7,8,8,9,9,10,10,11,11,12,12,13,13,0,0]),Qa=new re([16,17,18,0,8,7,9,6,10,5,11,4,12,3,13,2,14,1,15]),ts=function(e,n){for(var t=new ce(31),r=0;r<31;++r)t[r]=
n+=1<<e[r-1];for(var o=new zt(t[30]),r=1;r<30;++r)for(var s=t[r];s<t[r+1];++s)o[s]=s-t[r]<<5|r;return{b:t,r:o}},rs=ts(Lt,2),To=rs.b,Ot=rs.r;To[28]=258,Ot[258]=28;
var as=ts(Dt,0),Oi=as.b,Ja=as.r,At=new ce(32768);for(H=0;H<32768;++H)be=(H&43690)>>1|(H&21845)<<1,be=(be&52428)>>2|(be&13107)<<2,be=(be&61680)>>4|(be&3855)<<4,At[H]=
((be&65280)>>8|(be&255)<<8)>>1;var be,H,rn=(function(e,n,t){for(var r=e.length,o=0,s=new ce(n);o<r;++o)e[o]&&++s[e[o]-1];var i=new ce(n);for(o=1;o<n;++o)i[o]=i[o-
1]+s[o-1]<<1;var c;if(t){c=new ce(1<<n);var d=15-n;for(o=0;o<r;++o)if(e[o])for(var l=o<<4|e[o],u=n-e[o],m=i[e[o]-1]++<<u,f=m|(1<<u)-1;m<=f;++m)c[At[m]>>d]=l}else
for(c=new ce(r),o=0;o<r;++o)e[o]&&(c[o]=At[i[e[o]-1]++]>>15-e[o]);return c}),Te=new re(288);for(H=0;H<144;++H)Te[H]=8;var H;for(H=144;H<256;++H)Te[H]=9;var H;for(H=
256;H<280;++H)Te[H]=7;var H;for(H=280;H<288;++H)Te[H]=8;var H,Bn=new re(32);for(H=0;H<32;++H)Bn[H]=5;var H,zo=rn(Te,9,0);var Lo=rn(Bn,5,0);var ss=function(e){return(e+7)/8|0},os=function(e,n,t){return(n==null||n<0)&&(n=0),(t==null||t>e.length)&&(t=e.length),new re(e.subarray(n,t))};var Do=["unexpected EOF","invalid block type","invalid length/literal","invalid distance","stream finished","no stream handler",,"no callback","invalid UTF-8 da\
ta","extra field too long","date not in range 1980-2099","filename too long","stream finishing","invalid zip data"],Fn=function(e,n,t){var r=new Error(n||Do[e]);
if(r.code=e,Error.captureStackTrace&&Error.captureStackTrace(r,Fn),!t)throw r;return r};var we=function(e,n,t){t<<=n&7;var r=n/8|0;e[r]|=t,e[r+1]|=t>>8},nn=function(e,n,t){t<<=n&7;var r=n/8|0;e[r]|=t,e[r+1]|=t>>8,e[r+2]|=t>>16},Mt=function(e,n){for(var t=[],
r=0;r<e.length;++r)e[r]&&t.push({s:r,f:e[r]});var o=t.length,s=t.slice();if(!o)return{t:ls,l:0};if(o==1){var i=new re(t[0].s+1);return i[t[0].s]=1,{t:i,l:1}}t.sort(
function(M,O){return M.f-O.f}),t.push({s:-1,f:25001});var c=t[0],d=t[1],l=0,u=1,m=2;for(t[0]={s:-1,f:c.f+d.f,l:c,r:d};u!=o-1;)c=t[t[l].f<t[m].f?l++:m++],d=t[l!=
u&&t[l].f<t[m].f?l++:m++],t[u++]={s:-1,f:c.f+d.f,l:c,r:d};for(var f=s[0].s,r=1;r<o;++r)s[r].s>f&&(f=s[r].s);var p=new ce(f+1),v=Pt(t[u-1],p,0);if(v>n){var r=0,_=0,
h=v-n,b=1<<h;for(s.sort(function(O,w){return p[w.s]-p[O.s]||O.f-w.f});r<o;++r){var k=s[r].s;if(p[k]>n)_+=b-(1<<v-p[k]),p[k]=n;else break}for(_>>=h;_>0;){var y=s[r].
s;p[y]<n?_-=1<<n-p[y]++-1:++r}for(;r>=0&&_;--r){var z=s[r].s;p[z]==n&&(--p[z],++_)}v=n}return{t:new re(p),l:v}},Pt=function(e,n,t){return e.s==-1?Math.max(Pt(e.
l,n,t+1),Pt(e.r,n,t+1)):n[e.s]=t},Xa=function(e){for(var n=e.length;n&&!e[--n];);for(var t=new ce(++n),r=0,o=e[0],s=1,i=function(d){t[r++]=d},c=1;c<=n;++c)if(e[c]==
o&&c!=n)++s;else{if(!o&&s>2){for(;s>138;s-=138)i(32754);s>2&&(i(s>10?s-11<<5|28690:s-3<<5|12305),s=0)}else if(s>3){for(i(o),--s;s>6;s-=6)i(8304);s>2&&(i(s-3<<5|
8208),s=0)}for(;s--;)i(o);s=1,o=e[c]}return{c:t.subarray(0,r),n}},tn=function(e,n){for(var t=0,r=0;r<n.length;++r)t+=e[r]*n[r];return t},is=function(e,n,t){var r=t.
length,o=ss(n+2);e[o]=r&255,e[o+1]=r>>8,e[o+2]=e[o]^255,e[o+3]=e[o+1]^255;for(var s=0;s<r;++s)e[o+s+4]=t[s];return(o+4+r)*8},Ka=function(e,n,t,r,o,s,i,c,d,l,u){
we(n,u++,t),++o[256];for(var m=Mt(o,15),f=m.t,p=m.l,v=Mt(s,15),_=v.t,h=v.l,b=Xa(f),k=b.c,y=b.n,z=Xa(_),M=z.c,O=z.n,w=new ce(19),E=0;E<k.length;++E)++w[k[E]&31];
for(var E=0;E<M.length;++E)++w[M[E]&31];for(var S=Mt(w,7),C=S.t,j=S.l,A=19;A>4&&!C[Qa[A-1]];--A);var P=l+5<<3,D=tn(o,Te)+tn(s,Bn)+i,F=tn(o,f)+tn(s,_)+i+14+3*A+tn(
w,C)+2*w[16]+3*w[17]+7*w[18];if(d>=0&&P<=D&&P<=F)return is(n,u,e.subarray(d,d+l));var B,N,Z,g;if(we(n,u,1+(F<D)),u+=2,F<D){B=rn(f,p,0),N=f,Z=rn(_,h,0),g=_;var I=rn(
C,j,0);we(n,u,y-257),we(n,u+5,O-1),we(n,u+10,A-4),u+=14;for(var E=0;E<A;++E)we(n,u+3*E,C[Qa[E]]);u+=3*A;for(var q=[k,M],V=0;V<2;++V)for(var ae=q[V],E=0;E<ae.length;++E){
var ne=ae[E]&31;we(n,u,I[ne]),u+=C[ne],ne>15&&(we(n,u,ae[E]>>5&127),u+=ae[E]>>12)}}else B=zo,N=Te,Z=Lo,g=Bn;for(var E=0;E<c;++E){var Q=r[E];if(Q>255){var ne=Q>>
18&31;nn(n,u,B[ne+257]),u+=N[ne+257],ne>7&&(we(n,u,Q>>23&31),u+=Lt[ne]);var ze=Q&31;nn(n,u,Z[ze]),u+=g[ze],ze>3&&(nn(n,u,Q>>5&8191),u+=Dt[ze])}else nn(n,u,B[Q]),
u+=N[Q]}return nn(n,u,B[256]),u+N[256]},Io=new zt([65540,131080,131088,131104,262176,1048704,1048832,2114560,2117632]),ls=new re(0),jo=function(e,n,t,r,o,s){var i=s.
z||e.length,c=new re(r+i+5*(1+Math.ceil(i/7e3))+o),d=c.subarray(r,c.length-o),l=s.l,u=(s.r||0)&7;if(n){u&&(d[0]=s.r>>3);for(var m=Io[n-1],f=m>>13,p=m&8191,v=(1<<
t)-1,_=s.p||new ce(32768),h=s.h||new ce(v+1),b=Math.ceil(t/3),k=2*b,y=function(Un){return(e[Un]^e[Un+1]<<b^e[Un+2]<<k)&v},z=new zt(25e3),M=new ce(288),O=new ce(
32),w=0,E=0,S=s.i||0,C=0,j=s.w||0,A=0;S+2<i;++S){var P=y(S),D=S&32767,F=h[P];if(_[D]=F,h[P]=D,j<=S){var B=i-S;if((w>7e3||C>24576)&&(B>423||!l)){u=Ka(e,d,0,z,M,O,
E,C,A,S-A,u),C=w=E=0,A=S;for(var N=0;N<286;++N)M[N]=0;for(var N=0;N<30;++N)O[N]=0}var Z=2,g=0,I=p,q=D-F&32767;if(B>2&&P==y(S-q))for(var V=Math.min(f,B)-1,ae=Math.
min(32767,S),ne=Math.min(258,B);q<=ae&&--I&&D!=F;){if(e[S+Z]==e[S+Z-q]){for(var Q=0;Q<ne&&e[S+Q]==e[S+Q-q];++Q);if(Q>Z){if(Z=Q,g=q,Q>V)break;for(var ze=Math.min(
q,Q-2),Bt=0,N=0;N<ze;++N){var Hn=S-q+N&32767,vs=_[Hn],Nt=Hn-vs&32767;Nt>Bt&&(Bt=Nt,F=Hn)}}}D=F,F=_[D],q+=D-F&32767}if(g){z[C++]=268435456|Ot[Z]<<18|Ja[g];var Ft=Ot[Z]&
31,Ht=Ja[g]&31;E+=Lt[Ft]+Dt[Ht],++M[257+Ft],++O[Ht],j=S+Z,++w}else z[C++]=e[S],++M[e[S]]}}for(S=Math.max(S,j);S<i;++S)z[C++]=e[S],++M[e[S]];u=Ka(e,d,l,z,M,O,E,C,
A,S-A,u),l||(s.r=u&7|d[u/8|0]<<3,u-=7,s.h=h,s.p=_,s.i=S,s.w=j)}else{for(var S=s.w||0;S<i+l;S+=65535){var qn=S+65535;qn>=i&&(d[u/8|0]=l,qn=i),u=is(d,u+1,e.subarray(
S,qn))}s.i=i}return os(c,0,r+ss(u)+o)},Ro=(function(){for(var e=new Int32Array(256),n=0;n<256;++n){for(var t=n,r=9;--r;)t=(t&1&&-306674912)^t>>>1;e[n]=t}return e})(),
Bo=function(){var e=-1;return{p:function(n){for(var t=e,r=0;r<n.length;++r)t=Ro[t&255^n[r]]^t>>>8;e=t},d:function(){return~e}}};var No=function(e,n,t,r,o){if(!o&&(o={l:1},n.dictionary)){var s=n.dictionary.subarray(-32768),i=new re(s.length+e.length);i.set(s),i.set(e,s.length),e=i,o.w=s.length}
return jo(e,n.level==null?6:n.level,n.mem==null?o.l?Math.ceil(Math.max(8,Math.min(13,Math.log(e.length)))*1.5):20:12+n.mem,t,r,o)},cs=function(e,n){var t={};for(var r in e)
t[r]=e[r];for(var r in n)t[r]=n[r];return t};var te=function(e,n,t){for(;t;++n)e[n]=t,t>>>=8};function Fo(e,n){return No(e,n||{},0,0)}var us=function(e,n,t,r){for(var o in e){var s=e[o],i=n+o,c=r;Array.isArray(s)&&(c=cs(r,s[1]),s=s[0]),s instanceof re?t[i]=[s,c]:(t[i+="/"]=[new re(0),c],us(s,i,
t,r))}},es=typeof TextEncoder<"u"&&new TextEncoder,Ho=typeof TextDecoder<"u"&&new TextDecoder,qo=0;try{Ho.decode(ls,{stream:!0}),qo=1}catch{}function Nn(e,n){if(n){for(var t=new re(e.length),r=0;r<e.length;++r)t[r]=e.charCodeAt(r);return t}if(es)return es.encode(e);for(var o=e.length,s=new re(e.length+
(e.length>>1)),i=0,c=function(u){s[i++]=u},r=0;r<o;++r){if(i+5>s.length){var d=new re(i+8+(o-r<<1));d.set(s),s=d}var l=e.charCodeAt(r);l<128||n?c(l):l<2048?(c(192|
l>>6),c(128|l&63)):l>55295&&l<57344?(l=65536+(l&1047552)|e.charCodeAt(++r)&1023,c(240|l>>18),c(128|l>>12&63),c(128|l>>6&63),c(128|l&63)):(c(224|l>>12),c(128|l>>
6&63),c(128|l&63))}return os(s,0,i)}var Tt=function(e){var n=0;if(e)for(var t in e){var r=e[t].length;r>65535&&Fn(9),n+=r+4}return n},ns=function(e,n,t,r,o,s,i,c){var d=r.length,l=t.extra,u=c&&c.length,
m=Tt(l);te(e,n,i!=null?33639248:67324752),n+=4,i!=null&&(e[n++]=20,e[n++]=t.os),e[n]=20,n+=2,e[n++]=t.flag<<1|(s<0&&8),e[n++]=o&&8,e[n++]=t.compression&255,e[n++]=
t.compression>>8;var f=new Date(t.mtime==null?Date.now():t.mtime),p=f.getFullYear()-1980;if((p<0||p>119)&&Fn(10),te(e,n,p<<25|f.getMonth()+1<<21|f.getDate()<<16|
f.getHours()<<11|f.getMinutes()<<5|f.getSeconds()>>1),n+=4,s!=-1&&(te(e,n,t.crc),te(e,n+4,s<0?-s-2:s),te(e,n+8,t.size)),te(e,n+12,d),te(e,n+14,m),n+=16,i!=null&&
(te(e,n,u),te(e,n+6,t.attrs),te(e,n+10,i),n+=14),e.set(r,n),n+=d,m)for(var v in l){var _=l[v],h=_.length;te(e,n,+v),te(e,n+2,h),e.set(_,n+4),n+=4+h}return u&&(e.
set(c,n),n+=u),n},Uo=function(e,n,t,r,o){te(e,n,101010256),te(e,n+8,t),te(e,n+10,t),te(e,n+12,r),te(e,n+16,o)};function ps(e,n){n||(n={});var t={},r=[];us(e,"",t,n);var o=0,s=0;for(var i in t){var c=t[i],d=c[0],l=c[1],u=l.level==0?0:8,m=Nn(i),f=m.length,p=l.comment,v=p&&
Nn(p),_=v&&v.length,h=Tt(l.extra);f>65535&&Fn(11);var b=u?Fo(d,l):d,k=b.length,y=Bo();y.p(d),r.push(cs(l,{size:d.length,crc:y.d(),c:b,f:m,m:v,u:f!=i.length||v&&
p.length!=_,o,compression:u})),o+=30+f+h+k,s+=76+2*(f+h)+(_||0)+k}for(var z=new re(s+22),M=o,O=s-o,w=0;w<r.length;++w){var m=r[w];ns(z,m.o,m,m.f,m.u,m.c.length);
var E=30+m.f.length+Tt(m.extra);z.set(m.c,m.o+E),ns(z,o,m,m.f,m.u,m.c.length,m.o,m.m),o+=16+E+(m.m?m.m.length:0)}return Uo(z,o,r.length,O,M),z}var $o=[{value:"summary",kind:"summary",label:"One-page Summary",icon:"scroll-text"},{value:"pdd",kind:"pdd",label:"Design Doc",icon:"file-text"},{value:"common",
kind:"common",label:"Shared Standards",icon:"file-stack"},{value:"learn",kind:"learn",label:"Learn",icon:"graduation-cap"},{value:"curriculum",kind:"curriculum",
label:"Curriculum",icon:"book-marked"},{value:"json",kind:"program-json",label:"For ACE (program.json)",icon:"braces",muted:!0}];function Go({items:e}){let[n,t]=R(
e[0]&&e[0].id),[r,o]=R({});ie(()=>{let u=0,m=()=>{u=0;let p=Math.min(220,window.innerHeight/5),v=e[0]&&e[0].id;for(let _ of e){let h=document.getElementById(_.id);
h&&h.getBoundingClientRect().top<=p&&(v=_.id)}t(v)},f=()=>{u||(u=requestAnimationFrame(m))};return document.addEventListener("scroll",f,{capture:!0,passive:!0}),
m(),()=>{document.removeEventListener("scroll",f,{capture:!0}),u&&cancelAnimationFrame(u)}},[e]);let s=e,i=Math.min(...e.map(u=>u.level));if(e.filter(u=>u.level===
i).length===1&&e.length>1&&(s=e.filter(u=>u.level>i)),s.length<2)return a("div",{class:"toc"});let c=Math.min(...s.map(u=>u.level)),d=[];s.filter(u=>u.level<=c+
1).forEach(u=>{u.level===c||!d.length||d[d.length-1].head.level!==c?d.push({head:u,kids:[]}):d[d.length-1].kids.push(u)});let l=(u,m)=>{u.preventDefault();let f=document.
getElementById(m);f&&f.scrollIntoView({behavior:"smooth",block:"start"}),t(m)};return a("nav",{class:"toc","aria-label":"Contents"},a("div",{class:"toc-title"},
"Contents"),a("ol",null,d.map(u=>{let m=u.head.id===n||u.kids.some(p=>p.id===n),f=u.kids.length>0&&(r[u.head.id]!=null?r[u.head.id]:m);return a("li",{class:"toc\
-group"+(m?" here":"")},a("div",{class:"toc-row toc-l0"+(n===u.head.id?" on":"")},a("a",{href:"#"+u.head.id,onClick:p=>l(p,u.head.id)},u.head.text),u.kids.length?
a("button",{type:"button",class:"toc-fold"+(f?" open":""),"aria-expanded":f?"true":"false","aria-label":(f?"Hide":"Show")+" the subsections of "+u.head.text,onClick:()=>o(
Object.assign({},r,{[u.head.id]:!f}))},a(T,{name:"chevron-right",size:14})):null),f?a("ol",null,u.kids.map(p=>a("li",{class:"toc-row toc-l1"+(n===p.id?" on":"")},
a("a",{href:"#"+p.id,onClick:v=>l(v,p.id)},p.text)))):null)})))}function Wo({text:e}){let n=X(()=>e.replace(/[&<>]/g,t=>({"&":"&amp;","<":"&lt;",">":"&gt;"})[t]).
replace(/("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false|null)\b|(-?\d+(?:\.\d+)?)/g,(t,r,o,s,i)=>r?o?`<span class="j-key">${r}</span>${o}`:`<span class="j-str">${r}</\
span>`:s?`<span class="j-lit">${s}</span>`:`<span class="j-num">${i}</span>`),[e]);return a("pre",{class:"json-view"},a("code",{dangerouslySetInnerHTML:{__html:n}}))}
function ds({ctx:e}){let{lib:n,records:t,params:r,G:o}=e,s=Et(e),[i,c]=R(!1),[d,l]=R(!1),[u,m]=R(!1),f=s?s.key:"",p=X(()=>{try{return{pack:o.buildInputPack(t,f,
{libraryVersion:e.libraryVersion})}}catch(P){return{error:oe(P,"write the documents")}}},[t,f]),v=X(()=>xn(o,n,t,f),[n,t,f]),_=X(()=>p.pack?ma(p.pack,s):[],[p]),
h=$o.filter(P=>_.some(D=>D.kind===P.kind)),b=h.find(P=>P.value===r.doc)||h[0],k=b?_.find(P=>P.kind===b.kind):null,y=X(()=>k&&b.kind!=="program-json"?In(k.text):
[],[k]),z=X(()=>Ba(y,3),[y]),M=!!(e.canopy.host&&e.canopy.host.available),O=ga(M);if(p.error)return a("div",{class:"builder"},a(Rn,{ctx:e,program:s,view:"previe\
w"}),a("main",{class:"page page-narrow"},a(_e,{tone:"error",title:"The documents could not be written"},p.error)));async function w(){try{await e.canopy.download(
k.name,k.mime,k.text)}catch(P){se(oe(P,"download "+k.name))}}function E(){let P={};return _.forEach(D=>{P[D.name]=Nn(D.text)}),ps(P,{level:6,mtime:new Date("202\
6-01-01T00:00:00Z")})}async function S(){let P=En(s.name+" "+s.version)+"-build-pack.zip";try{await e.canopy.download(P,"application/zip",E())}catch(D){se(oe(D,
"download the build pack"))}}async function C(){if(!M){c(!0);return}l(!0);try{await fa(o,e.canopy,t,s.key,{programId:s.key,libraryVersion:e.libraryVersion}),se(
"ace-web is starting the build run for "+s.name+" "+s.version+".","success")}catch(P){se(oe(P,"start the build run"))}finally{l(!1)}}let j=P=>e.setParams(Object.
assign({},r,{program:s.key,view:"preview",doc:P,build:""})),A=ba(p.pack.program_json);return a("div",{class:"builder"},a(Rn,{ctx:e,program:s,view:"preview"}),a(
St,{ctx:e,program:s}),a("div",{class:"page-band"},a("div",{class:"ready"},a("div",{class:"ready-text"},a("div",{class:"ready-title"},a(T,{name:"circle-check",size:20}),
"Review and build ",s.name," ",s.version),a("div",{class:"ready-sub ready-docs"},jn),a("div",{class:"ready-sub"},W(v.componentsOn,"component"),", ",W(v.forms.length,
"form"),", ",W(v.lessons.length,"Learn lesson"),", ",W(v.roles.length,"role"),"."),a("div",{class:"ready-left",role:"note"},a("span",{class:"ready-left-words"},
Ct),A.total?a("button",{type:"button",class:"link-btn","aria-expanded":u?"true":"false",onClick:()=>m(!u)},u?"Hide the list":"Show what is on default"):null),u?
a("div",{class:"ready-left-more"},a("p",{class:"muted-sm"},A.words,'. Each reads "To decide" in the design doc.'),a("ul",{class:"ready-left-list"},A.settings.map(
P=>a("li",null,a("strong",null,P.component,":")," ",P.labels.join(", "))))):null,i?a("div",{class:"how-line",role:"note"},a(T,{name:"info",size:14}),a("span",null,
ya," ",a("a",{href:e.aceWebUrl,target:"_blank",rel:"noopener noreferrer",class:"how-link"},"Open ace-web",a(T,{name:"external-link",size:12})))):null),a("div",{
class:"row-gap ready-actions"},[O.secondary,O.primary].map((P,D)=>a(G,{key:P.id,variant:D?"primary":P.id==="how-builds-start"?"ghost":"secondary",size:D?"lg":"m\
d",icon:P.icon,busy:P.id==="start-run"&&d,"aria-expanded":P.id==="how-builds-start"?i?"true":"false":void 0,onClick:P.id==="start-run"?C:P.id==="download-pack"?
S:()=>c(!i)},P.label))))),a("div",{class:"doc-toolbar"},a("div",{class:"doc-toolbar-inner"},a(Ln,{label:"Documents",value:b&&b.value,onChange:j,tabs:h}),a("div",
{class:"row-gap"},a(G,{icon:"download",onClick:w,title:k.name},"Download This Document")))),a("div",{class:"doc-grid"+(b.kind==="program-json"?" doc-grid-wide":
"")},b.kind==="program-json"?null:a(Go,{items:z}),a("article",{class:"doc-paper","aria-label":k.title},a("div",{class:"doc-meta"},a("span",{class:"doc-kind"},a(
T,{name:b.icon,size:14}),k.title),a("span",{class:"muted-sm"},(k.text.length/1024).toFixed(0)," kB · generated from the library, no model involved")),b.kind===
"program-json"?a(Wo,{text:k.text}):a(Ae,{blocks:y,class:"doc"}))))}var Re={form:{label:"Forms",one:"Form",icon:"clipboard-list"},lesson:{label:"Lessons",one:"Lesson",icon:"graduation-cap"},script:{label:"Scripts",one:"Script",icon:"\
messages-square"},coaching_session:{label:"Sessions",one:"Coaching session",icon:"calendar"},curriculum_intro:{label:"Curriculum introductions",one:"Curriculum \
introduction",icon:"book-marked"},instrument:{label:"Instruments",one:"Instrument",icon:"ruler"},standard:{label:"Standards",one:"Standard",icon:"shield-check"},
shared_section:{label:"Shared sections",one:"Shared section",icon:"file-stack"}};function an(e){return/^reconstructed/.test(e||"")?"warning":e==="revised"?"info":
"neutral"}var ms="Rebuilt from Sophie Feintuch's emails; confirm the wording with her.";function It(e){return/^reconstructed/.test(e||"")?"To confirm":e==="revi\
sed"?"Revised":"Baseline"}function jt(e,n){return(n.used_by||[]).map(t=>{if(e.byKey.components[t])return{key:t,label:e.byKey.components[t].name,component:t};let r=e.
byKey.variants[t];return r?{key:t,label:(e.byKey.components[r.component]||{}).name+": "+r.name,component:r.component}:{key:t,label:t,component:t}})}function Vo(e,n){
let t=new Set;return jt(e,n).filter(r=>t.has(r.component)?!1:t.add(r.component)).map(r=>({key:r.component,label:(e.byKey.components[r.component]||{}).name||r.label}))}
var fs=Object.keys(Re);function Zo({ctx:e,block:n,onClose:t}){let{lib:r}=e,[o,s]=R(!1),[i,c]=R(n.body||""),[d,l]=R(!1),u=Re[n.type]||{one:n.type,icon:"circle-do\
t"},m=jt(r,n),f=r.blocks.filter(h=>h.revision_of===n.key),p=n.revision_of?r.byKey.blocks[n.revision_of]:null,v=n.program&&r.byKey.programs[n.program]?r.byKey.programs[n.
program].name+" "+r.byKey.programs[n.program].version:n.program;async function _(){if(n.id==null){se("This block has no record id, so it cannot be saved from he\
re.");return}l(!0);try{await e.act("update_blocks",{record:n.id,input:{body:i}}),e.setRecords(h=>Object.assign({},h,{blocks:(h.blocks||[]).map(b=>b.key===n.key?
Object.assign({},b,{body:i,updated_at:new Date().toISOString()}):b)})),se(n.title+" saved.","success"),s(!1)}catch(h){se(oe(h,"save "+n.title))}finally{l(!1)}}return a(
en,{open:!0,onClose:t,width:"min(720px, 92vw)",subtitle:a(K,null,a(T,{name:u.icon,size:14}),u.one),title:n.title,footer:e.isEditor?o?a(K,null,a("span",{class:"m\
uted-sm"},"Markdown. ",a("code",null,"{{tokens}}")," are filled in per program."),a("div",{class:"row-gap"},a(G,{variant:"ghost",onClick:()=>{c(n.body||""),s(!1)},
disabled:d},"Cancel"),a(G,{variant:"primary",icon:"check",busy:d,onClick:_},"Save Changes"))):a(K,null,a("span",{class:"muted-sm"},"Changes apply to every progr\
am that uses this block."),a(G,{icon:"pencil",onClick:()=>s(!0)},"Edit Text")):a("span",{class:"muted-sm"},a(T,{name:"eye",size:13})," Read only. Editors can ch\
ange the text.")},a("div",{class:"detail-meta"},a("div",null,a("span",{class:"dm-k"},"Status"),a(ee,{tone:an(n.status),title:an(n.status)==="warning"?ms:void 0},
It(n.status))),a("div",null,a("span",{class:"dm-k"},"Reference"),a("code",null,n.key)),v?a("div",null,a("span",{class:"dm-k"},"Program"),a("span",null,v)):null,
p?a("div",null,a("span",{class:"dm-k"},"Revises"),a("span",null,p.title)):null),n.summary?a("p",{class:"detail-summary"},n.summary):null,a("div",{class:"detail-\
section"},a("div",{class:"detail-label"},"Used by"),a("div",{class:"tag-row"},m.length?m.map(h=>a("span",{class:"tag",key:h.key},h.label)):a("span",{class:"mute\
d-sm"},"Every program"))),f.length?a("div",{class:"detail-section"},a("div",{class:"detail-label"},"Revisions"),a("div",{class:"tag-row"},f.map(h=>a("span",{class:"\
tag",key:h.key,title:"Reference "+h.key},h.key.split("@")[1]," · ",It(h.status))))):null,n.source?a("div",{class:"detail-source"},a(T,{name:"history",size:13}),
n.source):null,a("div",{class:"detail-section"},a("div",{class:"detail-label"},"Text"),o?a("textarea",{class:"block-editor",value:i,onInput:h=>c(h.currentTarget.
value),"aria-label":"Text of "+n.title,"data-autofocus":!0,spellcheck:!0}):a("div",{class:"detail-body"},a(Ae,{text:n.body}))))}function Yo({ctx:e}){let{lib:n,params:t}=e,
[r,o]=R(""),[s,i]=R(t.type||""),[c,d]=R(""),[l,u]=R(!1),[m,f]=R(null),p=n.blocks.filter(y=>l||!y.program&&!y.revision_of).slice().sort((y,z)=>fs.indexOf(y.type)-
fs.indexOf(z.type)||(y.order||0)-(z.order||0)||y.key.localeCompare(z.key)),v={};p.forEach(y=>{v[y.type]=(v[y.type]||0)+1});let _=r.trim().toLowerCase(),h=p.filter(
y=>(!s||y.type===s)&&(!c||an(y.status)===c)&&(!_||(y.title+" "+y.key+" "+(y.summary||"")+" "+jt(n,y).map(z=>z.label).join(" ")).toLowerCase().indexOf(_)>=0)),b=h.
slice(0,200),k=m?n.byKey.blocks[m]:null;return a("div",null,a("div",{class:"filters"},a("div",{class:"search"},a(T,{name:"search",size:16}),a("input",{type:"sea\
rch",placeholder:"Search titles, summaries and where used",value:r,onInput:y=>o(y.currentTarget.value),"aria-label":"Search building blocks"})),a("div",{class:"\
select select-sm"},a("select",{"aria-label":"Status",value:c,onChange:y=>d(y.currentTarget.value)},a("option",{value:""},"Any status"),a("option",{value:"neutra\
l"},"Baseline"),a("option",{value:"info"},"Revised"),a("option",{value:"warning"},"To confirm")),a(T,{name:"chevron-down",size:14,class:"select-caret"})),a("lab\
el",{class:"check"},a("input",{type:"checkbox",checked:l,onChange:y=>u(y.currentTarget.checked)}),a("span",null,"Include program-specific versions"))),a("div",{
class:"type-chips",role:"group","aria-label":"Type"},a("button",{type:"button",class:"chip"+(s?"":" on"),"aria-pressed":s?"false":"true",onClick:()=>i("")},"All\
 ",a("span",{class:"chip-count"},p.length)),Object.keys(Re).filter(y=>v[y]).map(y=>a("button",{type:"button",class:"chip"+(s===y?" on":""),"aria-pressed":s===y?
"true":"false",onClick:()=>i(s===y?"":y)},a(T,{name:Re[y].icon,size:13}),Re[y].label,a("span",{class:"chip-count"},v[y])))),a("div",{class:"result-count"},h.length===
p.length?`${h.length} building blocks`:`Showing ${h.length} of ${p.length}`),b.length?a("ul",{class:"block-list"},b.map(y=>{let z=Re[y.type]||{one:y.type,icon:"\
circle-dot"},M=Vo(n,y);return a("li",{key:y.key},a("button",{type:"button",class:"block-row",onClick:()=>f(y.key)},a("span",{class:"block-icon"},a(T,{name:z.icon,
size:16})),a("span",{class:"block-main"},a("span",{class:"block-title-row"},a("span",{class:"block-title"},y.title)),y.summary?a("span",{class:"block-summary"},
y.summary):null),a("span",{class:"block-used"},M.length?M.slice(0,2).map(O=>a("span",{class:"tag tag-sm"},O.label)):a("span",{class:"tag tag-sm tag-quiet"},"Eve\
ry program"),M.length>2?a("span",{class:"muted-sm"},"+",M.length-2):null),a("span",{class:"block-status"},y.status&&y.status!=="baseline"?a(ee,{tone:an(y.status),
title:an(y.status)==="warning"?ms:void 0},It(y.status)):a("span",{class:"muted-sm"},z.one)),a(T,{name:"chevron-right",size:16,class:"block-chev"})))})):a(Dn,{title:"\
Nothing matches"},"Try another word, or clear the type and status filters."),k?a(Zo,{ctx:e,block:k,onClose:()=>f(null),key:k.key}):null)}function Qo({ctx:e,component:n,
onClose:t}){let{lib:r}=e;return a(en,{open:!0,onClose:t,width:"min(760px, 92vw)",subtitle:a(K,null,a(T,{name:n.icon,size:14}),(r.byKey.phases[n.phase]||{}).name),
title:n.name},a("p",{class:"detail-summary"},n.description),a("div",{class:"detail-meta"},a("div",null,a("span",{class:"dm-k"},"Switching off"),a("span",null,n.
required?"Always on":"Optional",n.required_confirmed?"":" (to confirm)")),a("div",null,a("span",{class:"dm-k"},"Reference"),a("code",null,n.code," · ",n.key))),
a("p",{class:"muted-sm"},n.required_basis),n.variants.map(o=>{let s=r.byKey.variants[o];return a("section",{class:"variant-detail",key:o},a("div",{class:"varian\
t-detail-head"},a("h3",null,s.name),/named only/.test(s.status)?a(ee,null,"Not yet specified"):null,a("code",{class:"ref",title:"Reference"},s.key)),a("p",{class:"\
variant-when"},a("strong",null,"When to choose:")," ",s.when_to_choose),s.summary?a("p",{class:"muted"},s.summary):null,a("div",{class:"adds"},["forms","roles",
"lessons","payments"].map(i=>(s.adds[i]||[]).length?a("div",{class:"adds-row"},a("span",{class:"dm-k"},i.charAt(0).toUpperCase()+i.slice(1)),a("div",{class:"tag\
-row"},s.adds[i].map(c=>a("span",{class:"tag tag-sm"},c)))):null)),s.choices.length?a("div",{class:"md-table-wrap"},a("table",{class:"md-table choice-table"},a(
"thead",null,a("tr",null,a("th",null,"Setting"),a("th",null,"Kind"),a("th",null,"Allowed values"))),a("tbody",null,s.choices.map(i=>{let c=r.byKey.choices[i];return a(
"tr",null,a("td",null,c.label),a("td",null,a("span",{class:"kind"},c.kind.replace("_"," "))),a("td",null,c.allowed_values||c.help))})))):null)}))}function Jo({ctx:e}){
let{lib:n}=e,[t,r]=R(null);return a("div",{class:"catalogue"},n.phases.map((o,s)=>a("section",{class:"cat-phase",key:o.key},a("div",{class:"cat-phase-head"},a("\
span",{class:"phase-num "+Pe[o.key]},s+1),a("h2",null,o.name),a("span",{class:"muted-sm"},o.components.length," components")),a("div",{class:"cat-grid"},o.components.
map(i=>{let c=n.byKey.components[i],d=c.variants.reduce((l,u)=>l+n.byKey.variants[u].choices.length,0);return a("button",{type:"button",class:"cat-card",onClick:()=>r(
i)},a("span",{class:"comp-icon "+Pe[c.phase]},a(T,{name:c.icon,size:18})),a("span",{class:"cat-main"},a("span",{class:"cat-name"},c.name,c.required?a(T,{name:"l\
ock",size:12,class:"cat-lock",label:"Always on"}):null),a("span",{class:"cat-purpose"},c.purpose),a("span",{class:"cat-meta"},c.variants.length===1?"One way to \
run it":c.variants.length+" ways to run it"," · ",d," settings")))})))),t?a(Qo,{ctx:e,component:n.byKey.components[t],onClose:()=>r(null)}):null)}function Xo({
ctx:e}){let{lib:n}=e,[t,r]=R(null),o={};return n.openQuestions.forEach(s=>{(o[s.group||"Other"]=o[s.group||"Other"]||[]).push(s)}),a("div",{class:"questions"},Object.
keys(o).map(s=>a("section",{class:"q-group",key:s},a("h2",{class:"q-group-title"},s.charAt(0).toUpperCase()+s.slice(1)," ",a("span",{class:"muted-sm"},o[s].length)),
a("ul",{class:"q-list"},o[s].map(i=>a("li",{class:"q-item",key:i.key},a("button",{type:"button",class:"q-row","aria-expanded":t===i.key?"true":"false",onClick:()=>r(
t===i.key?null:i.key)},a("span",{class:"q-title"},i.title.replace(/[:\s]+$/,"")),a("span",{class:"q-tags"},i.components.slice(0,2).map(c=>a("span",{class:"tag t\
ag-sm"},(n.byKey.components[c]||{}).name||c))),a(ee,{tone:i.status==="settled"?"success":"marigold"},i.status==="settled"?"Settled":"Open"),a(T,{name:t===i.key?
"chevron-down":"chevron-right",size:16})),t===i.key?a("div",{class:"q-body"},a(Ae,{text:i.body}),a("div",{class:"ref"},"Reference ",i.key),i.source?a("div",{class:"\
detail-source"},a(T,{name:"history",size:13}),i.source):null):null))))))}function hs({ctx:e}){let{lib:n,params:t}=e,r=t.tab||"blocks",o=n.blocks.filter(s=>!s.program&&
!s.revision_of).length;return a("main",{class:"page"},a("header",{class:"page-head"},a("div",null,a("div",{class:"eyebrow"},"Library"),a("h1",{class:"page-title"},
"Content for every program"),a("p",{class:"page-sub"},"The building blocks programs are made from: forms, Learn lessons, scripts, coaching sessions, instruments\
, Standards and shared sections. Change a block once and every program that uses it follows."),a(je,{ctx:e}))),a(Ln,{label:"Library sections",value:r,onChange:s=>e.
setParams({tab:s==="blocks"?"":s}),tabs:[{value:"blocks",label:"Building Blocks",icon:"layers",count:o},{value:"components",label:"Components",icon:"layout-grid",
count:n.components.length},{value:"questions",label:"Open Questions",icon:"circle-help",count:n.openQuestions.filter(s=>s.status!=="settled").length}]}),a("div",
{class:"tab-panel"},r==="components"?a(Jo,{ctx:e}):r==="questions"?a(Xo,{ctx:e}):a(Yo,{ctx:e})))}var sn=typeof window<"u"&&!!window.CANOPY_DV;function Ko(){let e=document.documentElement;if(sn)return;let n=window.matchMedia?window.matchMedia("(prefers-color\
-scheme: dark)"):null,t=()=>e.classList.toggle("dark",!!(n&&n.matches));t(),n&&n.addEventListener&&n.addEventListener("change",t)}function Rt({page:e,ctx:n}){if(sn)
return null;let t=(r,o,s)=>a("a",{href:"#",class:"appbar-link"+(e===r||r==="programs"&&e==="program"?" on":""),"aria-current":e===r?"page":void 0,onClick:i=>{i.
preventDefault(),n.go(r,{})}},a(T,{name:s,size:16}),o);return a("header",{class:"appbar"},a("div",{class:"appbar-inner"},a("a",{href:"#",class:"brand",onClick:r=>{
r.preventDefault(),n.go("programs",{})}},a("span",{class:"brand-mark"},a(T,{name:"layers",size:16})),a("span",{class:"brand-name"},"PovGrad Library")),a("nav",{
class:"appbar-nav","aria-label":"App"},t("programs","Programs","layout-grid"),t("library","Library","library"))))}function ei({progress:e}){return a("div",{class:"\
loading-screen"},a("div",{class:"loading-card"},a("span",{class:"brand-mark brand-mark-lg"},a(T,{name:"layers",size:22})),a("div",{class:"loading-title"},"Loadi\
ng the library"),a("div",{class:"progress",role:"progressbar","aria-valuemin":0,"aria-valuemax":100,"aria-valuenow":Math.round(e*100)},a("span",{style:{width:Math.
max(6,e*100)+"%"}})),a("div",{class:"loading-sub"},"Components, variants, choices, building blocks and programs")))}function ni({canopy:e}){let n=e.app,t=ft(e),
[r,o]=R(document.body.getAttribute("data-page")||"programs"),[s,i]=R(Object.assign({},n.params||{})),[c,d]=R(String((n.params||{}).linked||"")),[l,u]=R(null),[m,
f]=R(0),[p,v]=R(null),[_,h]=R({pending:0,saving:0,error:null,savedAt:null}),b=me(null);b.current=l;let k=me({}),y=n.roles||[],z=y.indexOf("editor")>=0||y.indexOf(
"owner")>=0||y.indexOf("admin")>=0,M=n.settings||{},O=dr(()=>{v(null),na(n,f).then(u).catch(A=>v(oe(A,"load the library")))},[]);ie(O,[]);let w=X(()=>ha({delay:700,
onState:A=>{h(A),A.error&&se(oe({message:A.error},"save your change"))}}),[]),E=X(()=>l?ot(l):null,[l]),S={canopy:e,app:n,G:it,page:r,params:s,records:l,lib:E,isEditor:z,
saveState:_,libraryVersion:M.library_version||"",runFromHint:M.run_from_hint||"",aceWebUrl:_a(M),libraryOwner:String(M.library_owner||"").trim(),framed:t,linked:c,
go(A,P){if(A===r){C(P),window.scrollTo(0,0);return}if(t){o(A),C(P,!0);return}try{e.open(A,P||{})}catch(D){se(oe(D,"open that page"))}},async useProgram(A){try{await ia(
e,A),d(A.key),se(A.name+" "+A.version+" is now this opportunity's program.","success"),S.go("program",{program:A.key})}catch(P){se(oe(P,"use this program"))}},setParams:C,
setRecords:u,reload:O,updateProgramComponent(A){if(u(D=>dt(D,A)),!z)return;let P=A.program+"/"+A.component;w.save(P,async()=>{let D=(b.current.program_components||
[]).find(Z=>Z.program===A.program&&Z.component===A.component)||A,F=aa(D);if(D.id!=null)return n.act("update_program_components",{record:D.id,input:F});let B=await n.
act("create_program_components",{input:F}),N=B&&(B.id!=null?B.id:B.record&&B.record.id);return N!=null&&u(Z=>dt(Z,Object.assign({},(Z.program_components||[]).find(
g=>g.program===A.program&&g.component===A.component),{id:N}))),B}),w.save("date/"+A.program,async()=>{let D=Qe(),F=ua(b.current,A.program,D);return F&&(await n.
act(F.action,{record:F.record,input:F.input}),u(B=>Object.assign({},B,{programs:(B.programs||[]).map(N=>N.key===A.program?Object.assign({},N,{changed_on:D}):N)}))),
null})},updateProgram(A,P){u(D=>ka(D,A,P)),z&&w.save("program/"+A,async()=>{let D=(b.current.programs||[]).find(B=>B.key===A);if(!D||D.id==null)return null;let F={};
return["coach_display_name","group_display_name","curriculum","curriculum_title"].forEach(B=>{F[B]=D[B]==null?"":D[B]}),F.changed_on=Qe(),n.act("update_programs",
{record:D.id,input:F})})},replaceProgramRows(A,P,D){let F=(g,I)=>(Number(g.number!=null?g.number:g.order)||0)-(Number(I.number!=null?I.number:I.order)||0),B=(b.
current[P]||[]).filter(g=>g.program===A).sort(F),N=P+"/"+A,Z=B.slice(D.length).map(g=>g.id).filter(g=>g!=null);k.current[N]=(k.current[N]||[]).concat(Z),u(g=>vt(
g,A,P,D)),z&&w.save(N,async()=>{let g=(b.current[P]||[]).filter(V=>V.program===A).sort(F),I=[];for(let V=0;V<g.length;V++){let ae=Object.assign({},g[V]);delete ae.
id,delete ae.created_at,delete ae.updated_at,delete ae.created_by,g[V].id!=null?await n.act("update_"+P,{record:g[V].id,input:ae}):I.push({i:V,input:ae})}if(I.length){
let V=await n.createMany("create_"+P,I.map(ne=>ne.input)),ae={};I.forEach((ne,Q)=>{ae[ne.i]=V[Q].id}),u(ne=>vt(ne,A,P,(ne[P]||[]).filter(Q=>Q.program===A).sort(
F),ae))}let q=k.current[N]||[];k.current[N]=[];for(let V of q)await n.act("delete_"+P,{record:V,input:{}});return null})},async act(A,P){return n.act(A,P)},async createMany(A,P){
return n.createMany(A,P)}};function C(A,P){let D=Object.assign({},A||{});Object.keys(D).forEach(B=>{(D[B]==null||D[B]==="")&&delete D[B]});let F=P||(D.view||"")!==
(s.view||"")||(D.build||"")!==(s.build||"");i(D),F&&requestAnimationFrame(()=>{let B=document.getElementById("app");B&&B.scrollIntoView&&B.scrollIntoView({block:"\
start"})}),la(e)&&e.page.setParams(D).catch(()=>{})}if(p)return a("div",{class:"shell"+(sn?" no-appbar":"")},a(Rt,{page:r,ctx:S}),a("main",{class:"page page-nar\
row"},a(_e,{tone:"error",title:"The library did not load",action:a(G,{icon:"history",onClick:O},"Try Again")},p)),a(wt,null));if(!E)return a("div",{class:"shell"+
(sn?" no-appbar":"")},a(Rt,{page:r,ctx:S}),a(ei,{progress:m}));let j;return r==="library"?j=a(hs,{ctx:S}):r==="program"?j=s.view==="preview"?a(ds,{ctx:S}):a(Ya,
{ctx:S}):j=a(Ra,{ctx:S}),a("div",{class:"shell"+(sn?" no-appbar":"")},a(Rt,{page:r,ctx:S}),j,a(wt,null))}function ti(){Ko();let e=document.getElementById("app"),
n=window.canopy;if(!n){vn(a("div",{class:"page page-narrow"},a(_e,{tone:"error",title:"This page runs inside canopy"},"Open it from the PovGrad content library \
app in your canopy workspace.")),e);return}let t=()=>vn(a(ni,{canopy:n}),e);n.app?t():n.ready?n.ready.then(t):vn(a(Da,{label:"Waiting for canopy"}),e)}ti();})();
