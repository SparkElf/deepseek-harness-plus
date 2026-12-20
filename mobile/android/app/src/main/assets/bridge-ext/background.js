// 扩展 background 页：Gecko 实测 nativeMessaging 仅允许 privileged 扩展上下文（content script 报
// "Native messaging not allowed"），故 native port 由 background 持有，content script 经
// runtime.sendMessage / tabs.sendMessage 中继，page.js（MAIN 世界）经 window.postMessage 中继。
// connectNative 与原生 setMessageDelegate 注册存在竞态（委托未注册时落入 Android 不支持的
// NativeManifests 路径立即断口）——实测以重试连接 + 请求队列收敛。
var port = null;
var established = false;
var retries = 0;
var queue = [];
var tabs = new Set();
var owners = new Map();

function sendToTab(tabId, data) {
  browser.tabs.sendMessage(tabId, data).catch(function () {});
}

function broadcast(data) {
  tabs.forEach(function (tabId) { sendToTab(tabId, data); });
}

function onNativeMessage(msg) {
  established = true;
  if (msg && typeof msg.id === "number" && owners.has(msg.id)) {
    var tabId = owners.get(msg.id);
    owners.delete(msg.id);
    sendToTab(tabId, { __dshWire: true, message: msg });
    return;
  }
  // 事件（push.event）与无 id 响应：广播到全部已注册 tab。
  broadcast({ __dshWire: true, message: msg });
}

function connect() {
  var p = browser.runtime.connectNative("dsh_native");
  p.onMessage.addListener(onNativeMessage);
  p.onDisconnect.addListener(function () {
    if (port !== p) return;
    port = null;
    if (established) {
      established = false;
      broadcast({ __dshWire: true, disconnected: true });
    }
    if (retries < 10) {
      retries++;
      setTimeout(connect, 300);
    }
  });
  port = p;
  var pending = queue;
  queue = [];
  pending.forEach(function (message) { p.postMessage(message); });
}

browser.runtime.onMessage.addListener(function (data, sender) {
  if (!data || !sender.tab) return;
  if (data.__dshRegister === true) {
    tabs.add(sender.tab.id);
    return;
  }
  if (typeof data.__dshTheme === "boolean") {
    if (port) port.postMessage({ __dshTheme: data.__dshTheme });
    return;
  }
  if (data.__dshReq === true && data.message) {
    if (typeof data.message.id === "number") owners.set(data.message.id, sender.tab.id);
    if (port) port.postMessage(data.message);
    else queue.push(data.message);
  }
});

browser.tabs.onRemoved.addListener(function (tabId) {
  tabs.delete(tabId);
});

connect();
