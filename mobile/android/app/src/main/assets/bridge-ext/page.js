// MAIN 世界：定义页面可见的 window.dshNative（M1 契约 DshNativeBridge 形状）。
// 安装前握手：app.getInfo(id=0) 经原生 origin 校验 + bridgeProtocolVersion 精确相等，
// 不匹配则不安装（壳本地 protocol-mismatch 判定，不上 wire）。
(function () {
  "use strict";
  var PROTOCOL_VERSION = 1;
  var nextId = 1;
  var pending = new Map();
  var listeners = new Map();
  var installed = false;
  // network.state 是状态事件：缓冲最近值，订阅即回放（握手晚于首帧不丢）。
  var lastNetworkState = null;

  function rejectAllPending(reason) {
    pending.forEach(function (entry) { entry.reject(reason); });
    pending.clear();
  }

  window.addEventListener("message", function (event) {
    if (event.source !== window) return;
    var data = event.data;
    if (!data || data.__dshNativeWire !== true) return;
    if (data.disconnected === true) {
      rejectAllPending({ code: "internal", message: "native bridge disconnected" });
      return;
    }
    var msg = data.message;
    if (!msg || typeof msg !== "object") return;
    if (msg.id === 0) {
      if (!installed && msg.result && msg.result.bridgeProtocolVersion === PROTOCOL_VERSION) {
        installed = true;
        install();
      }
      return;
    }
    if (typeof msg.id === "number" && pending.has(msg.id)) {
      var entry = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) entry.reject({ code: msg.error.code, message: msg.error.message });
      else entry.resolve(msg.result);
      return;
    }
    if (typeof msg.event === "string") {
      if (msg.event === "network.state") lastNetworkState = msg.payload;
      var set = listeners.get(msg.event);
      if (set) set.forEach(function (cb) { cb(msg.payload); });
    }
  });

  function install() {
    window.dshNative = {
      protocolVersion: PROTOCOL_VERSION,
      request: function (method, params) {
        return new Promise(function (resolve, reject) {
          var id = nextId++;
          pending.set(id, { resolve: resolve, reject: reject });
          window.postMessage({
            __dshNativeRequest: true,
            message: { id: id, method: method, params: params || {} },
          }, "*");
        });
      },
      on: function (event, cb) {
        var set = listeners.get(event);
        if (!set) {
          set = new Set();
          listeners.set(event, set);
        }
        set.add(cb);
        if (event === "network.state" && lastNetworkState) cb(lastNetworkState);
        return function () { set.delete(cb); };
      },
    };
  }

  // 握手请求：原生对非配置 origin 直接断开 port，不会应答。
  window.postMessage({
    __dshNativeRequest: true,
    message: { id: 0, method: "app.getInfo", params: {} },
  }, "*");
})();
