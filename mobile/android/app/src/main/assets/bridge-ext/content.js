// 隔离世界：持有 connectNative port，与 MAIN 世界 page.js 经 window.postMessage 中继。
// 页面世界看不到 browser.runtime，隔离世界设置的 window 属性页面也看不到——双世界中继是
// GeckoView 上暴露页面可见 window.dshNative 的唯一适配层（Mozilla webchannel 同模式）。
(function () {
  "use strict";
  var port = browser.runtime.connectNative("dsh-native");

  port.onMessage.addListener(function (msg) {
    window.postMessage({ __dshNativeWire: true, message: msg }, "*");
  });
  port.onDisconnect.addListener(function () {
    window.postMessage({ __dshNativeWire: true, disconnected: true }, "*");
  });

  window.addEventListener("message", function (event) {
    if (event.source !== window) return;
    var data = event.data;
    if (!data || data.__dshNativeRequest !== true) return;
    port.postMessage(data.message);
  });
})();
