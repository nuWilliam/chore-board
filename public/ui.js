// Shared by the Today screen and Settings. Written for old browsers: no build step, plain script.
window.onerror = function (message, source, line) {
  var bar = document.createElement('p');
  bar.className = 'trouble';
  bar.textContent = 'The chore board hit a problem on this screen: ' + message + ' (line ' + line + '). Browser: ' + navigator.userAgent;
  document.body.insertBefore(bar, document.body.firstChild);
};

var UI = (function () {
  'use strict';

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    var key;
    for (key in attrs || {}) {
      if (!Object.prototype.hasOwnProperty.call(attrs, key) || attrs[key] == null || attrs[key] === false) continue;
      if (key === 'text') node.textContent = attrs[key];
      else if (key === 'on') listen(node, attrs[key]);
      else if (key === 'style') node.style.cssText = attrs[key];
      else if (key === 'value') node.value = attrs[key];
      else if (key === 'checked' || key === 'selected' || key === 'disabled') node[key] = Boolean(attrs[key]);
      else node.setAttribute(key, attrs[key] === true ? '' : attrs[key]);
    }
    append(node, children);
    return node;
  }
  function listen(node, handlers) {
    var name;
    for (name in handlers) if (Object.prototype.hasOwnProperty.call(handlers, name)) node.addEventListener(name, handlers[name]);
  }
  function append(node, children) {
    var list = children == null ? [] : (Object.prototype.toString.call(children) === '[object Array]' ? children : [children]);
    var i;
    for (i = 0; i < list.length; i += 1) {
      if (list[i] == null || list[i] === false) continue;
      node.appendChild(typeof list[i] === 'string' ? document.createTextNode(list[i]) : list[i]);
    }
  }
  function button(className, text, onClick) {
    return el('button', { type: 'button', 'class': className, text: text, on: { click: onClick } });
  }

  // done(error, data): error is a sentence for the screen, or null.
  function request(method, url, data, done) {
    var xhr = new XMLHttpRequest();
    xhr.open(method, url, true);
    xhr.timeout = 15000;
    xhr.setRequestHeader('Content-Type', 'application/json');
    xhr.onreadystatechange = function () {
      var parsed = null;
      if (xhr.readyState !== 4) return;
      try { parsed = JSON.parse(xhr.responseText); } catch (error) { parsed = null; }
      if (xhr.status >= 200 && xhr.status < 300 && parsed) done(null, parsed);
      else if (xhr.status === 403) done('This screen lost the family link. Open the long link with the key again.', null);
      else done(parsed && parsed.error ? parsed.error : 'That did not save. Check the Wi-Fi and try again.', null);
    };
    xhr.send(data == null ? null : JSON.stringify(data));
  }

  var toastTimer = null;
  function toast(text) {
    var root = document.getElementById('toast-root');
    root.innerHTML = '';
    root.appendChild(el('div', { 'class': 'toast', text: text }));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { root.innerHTML = ''; }, 5000);
  }

  // One sheet at a time, over the page. build(panel, close) fills it in, and may return a
  // function to run when the sheet closes. look "how" is the boys' sheet: a small X to close.
  function sheet(title, build, look) {
    var root = document.getElementById('sheet-root');
    var panel = el('div', { 'class': 'panel', role: 'dialog', 'aria-label': title });
    var tidy = null;
    function close() {
      root.innerHTML = '';
      if (tidy) tidy();
      tidy = null;
    }
    root.innerHTML = '';
    panel.appendChild(el('div', { 'class': 'panel-head' }, [
      el('h2', { text: title }),
      look === 'how' ? el('button', { type: 'button', 'class': 'quiet close', 'aria-label': 'Close', text: '✕', on: { click: close } }) : button('quiet close', 'Close', close)
    ]));
    tidy = build(panel, close) || null;
    root.appendChild(el('div', { 'class': 'backdrop' + (look ? ' ' + look : ''), on: { click: function (event) { if (event.target === event.currentTarget) close(); } } }, [panel]));
    return close;
  }
  function sheetOpen() {
    return document.getElementById('sheet-root').childNodes.length > 0;
  }

  // The grown-up check: a sum a small child cannot do. A wrong answer locks it for ten seconds.
  var lockedUntil = 0;
  function gate(title, line, onPass) {
    var wait = Math.ceil((lockedUntil - Date.now()) / 1000);
    var a = 6 + Math.floor(Math.random() * 4);
    var b = 6 + Math.floor(Math.random() * 4);
    var answers = [a + b];
    var offsets = [-3, -2, -1, 1, 2, 3, 4];
    var pickAt, i, swap, tmp;
    if (wait > 0) { toast('Wrong answer. Try again in ' + wait + ' seconds.'); return; }
    while (answers.length < 6) {
      pickAt = Math.floor(Math.random() * offsets.length);
      answers.push(a + b + offsets.splice(pickAt, 1)[0]);
    }
    for (i = answers.length - 1; i > 0; i -= 1) {
      swap = Math.floor(Math.random() * (i + 1));
      tmp = answers[i]; answers[i] = answers[swap]; answers[swap] = tmp;
    }
    sheet(title, function (panel, close) {
      panel.appendChild(el('p', { text: line }));
      panel.appendChild(el('p', { 'class': 'sum', text: 'Grown-ups: what is ' + a + ' + ' + b + '?' }));
      panel.appendChild(el('div', { 'class': 'answers' }, answers.map(function (answer) {
        return button('answer', String(answer), function () {
          close();
          if (answer === a + b) { onPass(); return; }
          lockedUntil = Date.now() + 10000;
          toast('Not quite. Ask a grown-up. The sum is locked for 10 seconds.');
        });
      })));
    });
  }

  return { el: el, button: button, request: request, toast: toast, sheet: sheet, sheetOpen: sheetOpen, gate: gate };
}());
