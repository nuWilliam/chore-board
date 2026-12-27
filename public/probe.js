// The screen check. It runs on anything, however old, records what this browser can do, shows
// the answers here, and saves them so they can be read at /probe/results.
(function () {
  var out = document.getElementById('app');
  var result = {};

  function attempt(name, test) {
    try { result[name] = test(); } catch (error) { result[name] = false; }
  }
  function supports(rule) {
    return Boolean(window.CSS && CSS.supports && CSS.supports(rule));
  }
  function flexGap() {
    var box = document.createElement('div');
    var gap;
    box.style.cssText = 'display:flex;flex-direction:column;row-gap:10px;position:absolute;visibility:hidden';
    box.appendChild(document.createElement('div'));
    box.appendChild(document.createElement('div'));
    document.body.appendChild(box);
    gap = box.scrollHeight === 10;
    document.body.removeChild(box);
    return gap;
  }
  function storage() {
    window.localStorage.setItem('probe', '1');
    window.localStorage.removeItem('probe');
    return true;
  }
  // A picture counts as drawn when it takes about one square and paints in colour.
  function emojiOk(pic) {
    var span = document.createElement('span');
    var canvas = document.createElement('canvas');
    var context = canvas.getContext('2d');
    var width, data, i;
    span.style.cssText = 'position:absolute;visibility:hidden;font-size:40px;line-height:1;white-space:nowrap';
    span.textContent = pic;
    document.body.appendChild(span);
    width = span.offsetWidth;
    document.body.removeChild(span);
    canvas.width = 48;
    canvas.height = 48;
    context.font = '32px sans-serif';
    context.textBaseline = 'top';
    context.fillText(pic, 4, 4);
    data = context.getImageData(0, 0, 48, 48).data;
    for (i = 0; i < data.length; i += 4) {
      if (data[i + 3] > 0 && (Math.abs(data[i] - data[i + 1]) > 24 || Math.abs(data[i + 1] - data[i + 2]) > 24)) return width >= 30 && width <= 60;
    }
    return false;
  }

  function show(saved) {
    var rows = [];
    var key;
    for (key in result) {
      if (Object.prototype.hasOwnProperty.call(result, key) && key !== 'emoji') rows.push('<tr><th>' + key + '</th><td>' + (result[key] === true ? 'yes' : result[key] === false ? 'NO' : result[key]) + '</td></tr>');
    }
    out.innerHTML = '<main class="page"><h1>Screen check</h1><p>' + saved + '</p><table class="probe"><tbody>' + rows.join('') + '</tbody></table><p><a href="/probe/results">See every screen checked so far</a></p></main>';
  }
  function send() {
    var xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/probe', true);
    xhr.setRequestHeader('Content-Type', 'application/json');
    xhr.onreadystatechange = function () {
      if (xhr.readyState === 4) show(xhr.status === 200 ? 'Saved. Nothing else to do on this screen.' : 'These could not be saved. Read them off the screen instead.');
    };
    xhr.send(JSON.stringify(result));
  }
  function withPictures(done) {
    var xhr = new XMLHttpRequest();
    xhr.open('GET', '/api/config', true);
    xhr.onreadystatechange = function () {
      var chores, seen, i, pic;
      if (xhr.readyState !== 4) return;
      try {
        chores = JSON.parse(xhr.responseText).config.chores;
        seen = {};
        result.emoji = [];
        for (i = 0; i < chores.length; i += 1) {
          pic = chores[i].kid && chores[i].kid.pic;
          if (pic && !seen[pic]) { seen[pic] = true; result.emoji.push({ pic: pic, ok: emojiOk(pic) }); }
        }
        result['pictures drawn'] = result.emoji.filter(function (e) { return e.ok; }).length + ' of ' + result.emoji.length;
      } catch (error) {
        result['pictures drawn'] = 'could not test';
      }
      done();
    };
    xhr.send(null);
  }

  result['inner width'] = window.innerWidth;
  result['inner height'] = window.innerHeight;
  result['screen width'] = window.screen.width;
  result['screen height'] = window.screen.height;
  result['pixel ratio'] = window.devicePixelRatio || 1;
  attempt('css grid', function () { return supports('(display: grid)'); });
  attempt('flexbox gap', flexGap);
  attempt('css custom properties', function () { return supports('(--a: 0)'); });
  attempt('fetch', function () { return typeof window.fetch === 'function'; });
  attempt('Promise', function () { return typeof window.Promise === 'function'; });
  attempt('async and await', function () { return typeof new Function('return (async function () {})')() === 'function'; });
  attempt('cookies', function () { return navigator.cookieEnabled === true; });
  attempt('localStorage', storage);
  attempt('service worker', function () { return 'serviceWorker' in navigator; });
  attempt('push alerts', function () { return 'PushManager' in window; });
  withPictures(send);
}());
