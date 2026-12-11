// 隔离世界：background（native port 持有者）与 MAIN 世界 page.js 之间的中继。
// 页面世界看不到 browser.runtime，隔离世界设置的 window 属性页面也看不到——世界中继是
// GeckoView 上暴露页面可见 window.dshNative 的唯一适配层（Mozilla webchannel 同模式）。
(function () {
  "use strict";
  browser.runtime.sendMessage({ __dshRegister: true });

  browser.runtime.onMessage.addListener(function (data) {
    // 重wrap 为页面世界合同信封（__dshNativeWire），不透传 background 的 __dshWire 内部信封。
    if (data && data.__dshWire === true) {
      window.postMessage({ __dshNativeWire: true, message: data.message, disconnected: data.disconnected === true }, "*");
    }
  });

  window.addEventListener("message", function (event) {
    if (event.source !== window) return;
    var data = event.data;
    if (!data || data.__dshNativeRequest !== true) return;
    browser.runtime.sendMessage({ __dshReq: true, message: data.message });
  });
})();
