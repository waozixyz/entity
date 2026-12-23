#include "zx/runtime.h"
#include <stdlib.h>

// A packaged extension uses its own account store. The cross-site hub loads
// a remote script and must never be compiled into a Manifest V3 package.
#if defined(__EMSCRIPTEN__) && !defined(WAOZI_PACKAGED_EXTENSION)
#include <emscripten.h>
EM_JS_DEPS(entity_shared_strings, "$UTF8ToString");
// The existing hub owns cross-site identity. This adapter keeps its messages
// separate from Emscripten filesystem mounting and never reloads the game.
// clang-format off
EM_JS(char *, shared_browser, (const char *input), {
  const request = JSON.parse(UTF8ToString(input));
  let state = Module.entitySharedAccount;
  if (!state) {
    state = Module.entitySharedAccount = {sink:{}, available:false, pending:true, serial:0, result:null};
    const attach = () => {
      const account = globalThis.WaoziAccount;
      if (!account) { state.pending=false; return; }
      account.attach(state.sink,2500).then(() => {
        state.available=state.sink.sharedAccountReady===true;state.pending=false;
      }, () => {state.pending=false;});
    };
    if (globalThis.WaoziAccount) attach();
    else {
      const script=document.createElement('script');
      script.src='https://account.waozi.xyz/share.js';
      script.onload=attach;script.onerror=() => {state.pending=false;};
      document.head.append(script);
    }
  }
  if (request.op === 'share' && !state.pending && globalThis.WaoziAccount) {
    state.pending=true;state.result=null;
    let success=false;
    globalThis.WaoziAccount.share(request.key,request.owner,request.onlyIfEmpty===true).then(answer => {
      success=!!(answer && answer.ok);
      return globalThis.WaoziAccount.load(2500);
    }).then(answer => {
      if (answer && answer.available) {
        Object.assign(state.sink,{sharedAccountReady:true,sharedAccountKey:answer.key,
          sharedAccountOwner:answer.owner,sharedAccountSignedOut:answer.signed_out,
          sharedAccountInitialized:answer.initialized,sharedProfileDocument:answer.profile});
        state.available=true;
      }
      state.result={ok:success};state.pending=false;
    }, () => {state.result={ok:false};state.pending=false;});
  } else if (request.op === 'withdraw' && !state.pending && globalThis.WaoziAccount && globalThis.WaoziAccount.withdraw) {
    state.pending=true;state.result=null;
    const done=ok => {state.result={ok};state.pending=false;};
    globalThis.WaoziAccount.withdraw(request.key,request.owner).then(answer => done(!!(answer && answer.ok)), () => done(false));
  } else if (request.op === 'profile' && !state.pending) {
    const hub='https://account.waozi.xyz';
    const frame=Array.from(document.querySelectorAll('iframe')).find(frame => frame.src===hub+'/hub');
    if (frame && frame.contentWindow) {
      state.pending=true;state.result=null;
      const id='entity-profile-'+(++state.serial);
      let timer;
      const finish=ok => {clearTimeout(timer);removeEventListener('message',receive);state.pending=false;state.result={ok};};
      const receive=event => {if(event.origin===hub && event.source===frame.contentWindow && event.data && event.data.id===id)finish(event.data.ok===true);};
      addEventListener('message',receive);
      timer=setTimeout(() => finish(false),5000);
      frame.contentWindow.postMessage({type:'profile',id,owner:request.owner,profile:request.profile},hub);
    } else state.result={ok:false};
  }
  const sink=state.sink;
  const bytes = new TextEncoder().encode(JSON.stringify({available:state.available || sink.sharedAccountReady===true, pending:state.pending,
    result:state.result, key:sink.sharedAccountKey || "", owner:sink.sharedAccountOwner || "",
    signed_out:sink.sharedAccountSignedOut || "", withdraws:!!(globalThis.WaoziAccount && globalThis.WaoziAccount.withdraw), initialized:sink.sharedAccountInitialized===true,
    profile:sink.sharedProfileDocument || ""}));
  const output = _zx_web_alloc(bytes.length + 1);
  HEAPU8.set(bytes, output);
  HEAPU8[output + bytes.length] = 0;
  return output;
});
// clang-format on
#endif

static ZxValue request_shared(ZxRuntime *r, ZxValue self, const ZxValue *args,
                              size_t count) {
  (void)self;
  if (count != 1 || args[0].type != ZX_STRING) {
    zx_error("entity.sharedAccount expects a request");
  }
#if defined(__EMSCRIPTEN__) && !defined(WAOZI_PACKAGED_EXTENSION)
  char *text = shared_browser(zx_to_utf8(r, args[0]));
  if (!text) {
    return zx_void();
  }
  ZxValue result = zx_utf8(r, text);
  free(text);
  return result;
#else
  (void)r;
  return zx_void();
#endif
}

void zx_entity_shared_register(ZxRuntime *r) {
  zx_register_native(r, "entity.sharedAccount", request_shared);
}
