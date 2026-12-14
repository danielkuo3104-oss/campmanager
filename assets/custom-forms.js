/* 營隊報名管理系統　© 2026 Daniel GUO. All rights reserved. */
/* 自訂表單：在學員管理頁的「預製表單」裡自己做簡單的表單（單選、多選、簡答，可以放圖片和網址）。
 * 學員和預製表單一樣，用姓名＋身分證字號（或從學員專區）找到自己的報名再填，答案記在學員的表單回報，只留最後一次。
 * 這個檔案是編輯器與回覆檢視；存檔走 updateProjectSettings({customForms})，圖片上傳走 uploadFormImage。 */

var CF_TYPES = [['single', '單選'], ['multi', '多選'], ['text', '簡答'], ['image', '圖片'], ['link', '網址']];
var CF_TYPE_LABEL = { single: '單選', multi: '多選', text: '簡答', image: '圖片', link: '網址' };
/** 可以填自訂表單的狀態（和交通方式調查一樣：已錄取、含待繳費） */
var CF_STATUSES = ['已報名', '資格審核中', '繳款待核覆', '匯款逾期', '匯款異常', '程序完成'];
var CF_LIMITS = { forms: 20, items: 40, options: 20 };

function cfIsQuestion(it) { return it.type === 'single' || it.type === 'multi' || it.type === 'text'; }
function cfQuestions(f) { return (f.items || []).filter(cfIsQuestion); }
/** 學員最後一次填這張表單的紀錄（沒填過是 null） */
function cfLast(s, f) { return (s.forms || []).filter(function (x) { return x.kind === 'c-' + f.id; }).pop() || null; }
function cfAnswerText(v) { return Array.isArray(v) ? v.join('、') : (v === undefined || v === null ? '' : String(v)); }
/** Google 雲端硬碟的分享連結改成可以直接顯示的圖片網址（和後端 driveImageUrl_ 相同） */
function cfDriveImg(url) {
  var m = String(url || '').match(/^https:\/\/(?:drive|docs)\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:export=\w+&)?id=)([\w-]{20,})/);
  return m ? 'https://drive.google.com/thumbnail?id=' + m[1] + '&sz=w1600' : String(url || '');
}
/** 只留要存的欄位（伺服器加上的 kind、url 不存） */
function cfClean(f) {
  return { id: f.id, title: f.title, intro: f.intro || '', done: f.done || '', on: !!f.on, items: (f.items || []).map(function (it) {
    var o = { id: it.id, type: it.type };
    if (cfIsQuestion(it)) { o.label = it.label || ''; o.required = !!it.required; if (it.hint) o.hint = it.hint; if (it.type !== 'text') o.options = (it.options || []).slice(); }
    else { o.url = it.url || ''; if (it.label) o.label = it.label; }
    return o;
  }) };
}

/** 圖片縮小到最長邊 1600px 再上傳（GIF 保留原檔，才不會失去動畫） */
function cfImageData(file) {
  return new Promise(function (resolve, reject) {
    if (!/^image\/(jpeg|png|gif|webp)$/.test(file.type)) { reject(new Error('請選 JPG、PNG、GIF 或 WebP 圖片')); return; }
    var rd = new FileReader();
    rd.onerror = function () { reject(new Error('讀不到這個檔案')); };
    rd.onload = function () {
      var src = rd.result;
      if (file.type === 'image/gif') { if (file.size > 5 * 1048576) reject(new Error('GIF 請小於 5 MB')); else resolve(src); return; }
      var img = new Image();
      img.onerror = function () { reject(new Error('這個檔案不是圖片')); };
      img.onload = function () {
        var k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
        if (k === 1 && file.size < 1.5 * 1048576) { resolve(src); return; }
        var c = document.createElement('canvas');
        c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
        var g = c.getContext('2d');
        var png = file.type === 'image/png';
        if (!png) { g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); }
        g.drawImage(img, 0, 0, c.width, c.height);
        var out = c.toDataURL(png ? 'image/png' : 'image/jpeg', .86);
        if (png && out.length > 4 * 1048576) { g.globalCompositeOperation = 'destination-over'; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); out = c.toDataURL('image/jpeg', .86); }
        resolve(out);
      };
      img.src = src;
    };
    rd.readAsDataURL(file);
  });
}

/**
 * 編輯一張自訂表單。f：現有的表單（新增時傳 null）。
 * opts.prefix：上傳圖片用；opts.save(表單) 回傳 Promise，成功才關閉視窗。回傳 Promise（關閉時 resolve，取消為 null）。
 */
function openCustomFormEditor(f, opts) {
  opts = opts || {};
  var draft = f ? JSON.parse(JSON.stringify(cfClean(f))) : { title: '', intro: '', done: '', on: false, items: [{ type: 'single', label: '', options: [], required: true }] };
  var body = el('<div class="cf-ed">' +
    '<label class="field"><span>表單標題<em>*</em></span><input class="input" name="cfTitle" maxlength="60" placeholder="例如 營隊晚會表演調查"><span class="hint">也是學員專區按鈕的文字</span></label>' +
    '<div class="field cf-intro"><span>表單說明（顯示在最上方，選填）</span><textarea class="input" name="cfIntro" rows="3"></textarea></div>' +
    '<label class="field"><span>送出後顯示的訊息（選填）</span><textarea class="input" name="cfDone" rows="2" placeholder="空白就顯示：已收到你的回覆，謝謝！之後有變動的話可以再填一次，籌辦團隊以最後一次為準。"></textarea></label>' +
    '<div class="cf-sec-title"><b>題目與內容</b><span class="small muted">學員先輸入姓名與身分證字號找到自己的報名，再回答下面的題目；最後一欄固定是「任何想說的話」。</span></div>' +
    '<div class="cf-items"></div>' +
    '<div class="cf-add"><span class="small muted">新增：</span></div></div>');
  body.querySelector('[name=cfTitle]').value = draft.title || '';
  var introTa = body.querySelector('[name=cfIntro]');
  introTa.value = draft.intro || '';
  body.querySelector('[name=cfDone]').value = draft.done || '';
  if (typeof chipEditor === 'function' && typeof formatToolbar === 'function') {
    var target = chipEditor(introTa);
    $('.cf-intro', body).insertBefore(formatToolbar(target, { vars: true }), introTa);
  }
  var box = $('.cf-items', body);

  /** 畫面上的內容寫回 draft */
  function collect() {
    draft.title = body.querySelector('[name=cfTitle]').value.trim();
    draft.intro = introTa.value;
    draft.done = body.querySelector('[name=cfDone]').value;
    $$('.cf-item', box).forEach(function (card, i) {
      var it = draft.items[i];
      function v(k) { var x = $('[data-k=' + k + ']', card); return x ? (x.type === 'checkbox' ? x.checked : x.value) : undefined; }
      if (cfIsQuestion(it)) {
        it.type = v('type') || it.type;
        it.label = String(v('label') || '').trim();
        it.hint = String(v('hint') || '').trim();
        it.required = !!v('required');
        if (it.type !== 'text') it.options = String(v('options') || '').split('\n').map(function (t) { return t.trim(); }).filter(Boolean);
        else delete it.options;
      } else {
        it.url = String(v('url') || '').trim();
        it.label = String(v('label') || '').trim();
      }
    });
  }

  function itemCard(it, i) {
    var n = draft.items.length;
    var card = el('<div class="cf-item"><div class="cf-item-head"><b></b><span class="grow"></span>' +
      '<button class="btn sm ghost" type="button" data-a="up"' + (i ? '' : ' disabled') + '>上移</button>' +
      '<button class="btn sm ghost" type="button" data-a="down"' + (i < n - 1 ? '' : ' disabled') + '>下移</button>' +
      '<button class="btn sm ghost" type="button" data-a="dup">複製</button>' +
      '<button class="btn sm ghost danger-text" type="button" data-a="del">刪除</button></div><div class="cf-item-body"></div></div>');
    $('b', card).textContent = '第 ' + (i + 1) + ' 項・' + CF_TYPE_LABEL[it.type];
    var b = $('.cf-item-body', card);
    if (cfIsQuestion(it)) {
      b.innerHTML = '<div class="cf-row"><label class="field grow"><span>題目<em>*</em></span><input class="input" data-k="label" maxlength="200"></label>' +
        '<label class="field cf-type"><span>類型</span><select class="input" data-k="type"><option value="single">單選</option><option value="multi">多選</option><option value="text">簡答</option></select></label></div>' +
        '<label class="field"><span>補充說明（選填，顯示在題目下方）</span><input class="input" data-k="hint" maxlength="300"></label>' +
        (it.type !== 'text' ? '<label class="field"><span>選項（一行一個）<em>*</em></span><textarea class="input" data-k="options" rows="4" placeholder="例如&#10;要&#10;不要"></textarea><span class="hint">最多 ' + CF_LIMITS.options + ' 個，每個最多 60 字</span></label>' : '<span class="hint">學員填一行文字，最多 500 字</span>') +
        '<label class="check"><input type="checkbox" data-k="required"><span>必填</span></label>';
      $('[data-k=label]', b).value = it.label || '';
      $('[data-k=type]', b).value = it.type;
      $('[data-k=hint]', b).value = it.hint || '';
      if ($('[data-k=options]', b)) $('[data-k=options]', b).value = (it.options || []).join('\n');
      $('[data-k=required]', b).checked = !!it.required;
      // 換類型：單選、多選共用選項；換成簡答時選項先留著，換回來還在
      $('[data-k=type]', b).addEventListener('change', function (e) {
        var next = e.target.value;
        e.target.value = it.type;
        collect();
        var keep = it._opts || it.options;
        it.type = next;
        if (it.type === 'text') it._opts = keep; else { it.options = keep || []; delete it._opts; }
        render();
      });
    } else if (it.type === 'image') {
      b.innerHTML = '<label class="field"><span>圖片網址<em>*</em></span><input class="input" data-k="url" maxlength="1000" placeholder="https://…（也可以貼 Google 雲端硬碟的分享連結）"></label>' +
        '<div class="row cf-up"><button class="btn sm" type="button" data-a="upload">從電腦上傳圖片</button><input type="file" accept="image/jpeg,image/png,image/gif,image/webp" hidden><span class="small muted">上傳的圖片存在系統帳號的 Google 雲端硬碟，知道連結的人可以看</span></div>' +
        '<img class="cf-img-pv" alt="圖片預覽">' +
        '<label class="field"><span>圖片說明（選填，顯示在圖片下方）</span><input class="input" data-k="label" maxlength="200"></label>';
      var urlIn = $('[data-k=url]', b), pv = $('.cf-img-pv', b), file = $('input[type=file]', b);
      function showPv() { var u = cfDriveImg(urlIn.value.trim()); pv.classList.toggle('hidden', !/^https:\/\//.test(u)); if (/^https:\/\//.test(u)) pv.src = u; }
      urlIn.value = it.url || '';
      $('[data-k=label]', b).value = it.label || '';
      urlIn.addEventListener('change', showPv);
      showPv();
      $('[data-a=upload]', b).addEventListener('click', function () { file.click(); });
      file.addEventListener('change', function () {
        var fl = file.files && file.files[0];
        file.value = '';
        if (!fl) return;
        withBusy(cfImageData(fl).then(function (d) { return api('uploadFormImage', opts.prefix, d, fl.name); })).then(function (r) {
          urlIn.value = r.url; showPv(); toast('已上傳圖片');
        }).catch(function (e) { toast(e.message, true); });
      });
    } else {
      b.innerHTML = '<label class="field"><span>網址<em>*</em></span><input class="input" data-k="url" maxlength="1000" placeholder="https://…"></label>' +
        '<label class="field"><span>顯示文字（選填，空白就顯示網址）</span><input class="input" data-k="label" maxlength="100" placeholder="例如 營隊場地地圖"></label>';
      $('[data-k=url]', b).value = it.url || '';
      $('[data-k=label]', b).value = it.label || '';
    }
    card.addEventListener('click', function (e) {
      var a = e.target.closest('[data-a]');
      if (!a || !card.contains(a) || a.closest('.cf-item') !== card) return;
      var k = a.getAttribute('data-a');
      if (k === 'upload') return;
      collect();
      if (k === 'up' && i > 0) draft.items.splice(i - 1, 0, draft.items.splice(i, 1)[0]);
      else if (k === 'down' && i < draft.items.length - 1) draft.items.splice(i + 1, 0, draft.items.splice(i, 1)[0]);
      else if (k === 'dup') { if (draft.items.length >= CF_LIMITS.items) { toast('每張表單最多 ' + CF_LIMITS.items + ' 項', true); return; } var c = JSON.parse(JSON.stringify(it)); delete c.id; draft.items.splice(i + 1, 0, c); }
      else if (k === 'del') draft.items.splice(i, 1);
      render();
    });
    return card;
  }

  function render() {
    box.innerHTML = '';
    if (!draft.items.length) box.appendChild(el('<div class="small muted cf-empty">還沒有題目，按下面的按鈕新增。</div>'));
    draft.items.forEach(function (it, i) { box.appendChild(itemCard(it, i)); });
  }
  var add = $('.cf-add', body);
  CF_TYPES.forEach(function (t) {
    var btn = el('<button class="btn sm" type="button"></button>');
    btn.textContent = '＋ ' + t[1];
    btn.addEventListener('click', function () {
      collect();
      if (draft.items.length >= CF_LIMITS.items) { toast('每張表單最多 ' + CF_LIMITS.items + ' 項', true); return; }
      draft.items.push(t[0] === 'single' || t[0] === 'multi' ? { type: t[0], label: '', options: [], required: true } : t[0] === 'text' ? { type: 'text', label: '', required: false } : { type: t[0], url: '', label: '' });
      render();
      var last = $$('.cf-item', box).pop();
      if (last) { last.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); var inp = $('input.input', last); if (inp) inp.focus({ preventScroll: true }); }
    });
    add.appendChild(btn);
  });
  render();

  /** 存檔前檢查；回傳錯誤文字 */
  function check() {
    if (!draft.title) return '請填表單標題';
    if (!draft.items.some(cfIsQuestion)) return '至少要有一題（單選、多選或簡答）';
    for (var i = 0; i < draft.items.length; i++) {
      var it = draft.items[i], where = '第 ' + (i + 1) + ' 項（' + CF_TYPE_LABEL[it.type] + '）';
      if (cfIsQuestion(it)) {
        if (!it.label) return where + '請填題目';
        if (it.type !== 'text' && !(it.options || []).length) return where + '「' + it.label + '」請填選項';
        if (it.type !== 'text' && it.options.length > CF_LIMITS.options) return where + '「' + it.label + '」的選項最多 ' + CF_LIMITS.options + ' 個';
      } else if (!/^https?:\/\/\S+$/i.test(it.url || '')) return where + '請填 https:// 開頭的網址';
    }
    return '';
  }

  return modal({
    title: f ? '編輯「' + f.title + '」' : '新增自訂表單', wide: true, cls: 'cf-modal', body: body,
    buttons: [{ label: '取消', value: null }, {
      label: '儲存', cls: 'primary',
      run: function () {
        collect();
        var bad = check();
        if (bad) throw new Error(bad);
        var out = JSON.parse(JSON.stringify(draft));
        out.items.forEach(function (it) { delete it._opts; if (it.type === 'text') delete it.options; if (!cfIsQuestion(it)) { delete it.required; delete it.hint; } });
        return Promise.resolve(opts.save ? opts.save(out) : out).then(function () { return out; });
      }
    }]
  });
}

/** 一張自訂表單的回覆：各題統計、每個人的答案、還沒填的人，可以下載 CSV（Excel 打得開） */
function openCustomFormReplies(f, students, o) {
  o = o || {};
  var list = students.filter(function (s) { return CF_STATUSES.indexOf(s.status) >= 0; });
  var done = list.filter(function (s) { return cfLast(s, f); }), miss = list.filter(function (s) { return !cfLast(s, f); });
  // 已取消的人填過的答案也列出來（標狀態），統計只算已錄取的
  var others = students.filter(function (s) { return CF_STATUSES.indexOf(s.status) < 0 && cfLast(s, f); });
  var qs = cfQuestions(f);
  var d = drawer({ title: '「' + f.title + '」的回覆', sub: esc('已錄取 ' + list.length + ' 人，已填 ' + done.length + ' 人' + (miss.length ? '，還沒填 ' + miss.length + ' 人' : '')), guard: false });
  var html = '<div class="drawer-section"><div class="row" style="gap:8px;flex-wrap:wrap"><button class="btn sm" type="button" data-a="csv">下載 CSV（Excel 可開）</button>' +
    (o.url ? '<button class="btn sm ghost" type="button" data-a="copy">複製表單連結</button>' : '') + '</div></div>';
  html += '<div class="drawer-section"><h3>各題統計</h3>' + (done.length ? qs.map(function (q) {
    var ans = done.map(function (s) { return (cfLast(s, f).ans || {})[q.id]; }).filter(function (v) { return Array.isArray(v) ? v.length : v; });
    var h = '<div class="cf-stat"><div class="cf-stat-q"><b>' + esc(q.label) + '</b><span class="small muted">' + CF_TYPE_LABEL[q.type] + '・' + ans.length + ' 人回答</span></div>';
    if (q.type === 'text') {
      var named = done.filter(function (s) { return (cfLast(s, f).ans || {})[q.id]; });
      h += named.length ? '<ul class="cf-text-ans">' + named.map(function (s) { return '<li><b>' + esc(s.name) + '</b>' + esc(cfLast(s, f).ans[q.id]) + '</li>'; }).join('') + '</ul>' : '<div class="small muted">還沒有人回答</div>';
    } else {
      var c = {}, opts = (q.options || []).slice();
      ans.forEach(function (v) { (Array.isArray(v) ? v : [v]).forEach(function (x) { c[x] = (c[x] || 0) + 1; if (opts.indexOf(x) < 0) opts.push(x); }); });
      h += opts.map(function (op) {
        var n = c[op] || 0, pct = ans.length ? Math.round(n * 100 / ans.length) : 0;
        return '<div class="cf-bar-row"><span class="cf-bar-label">' + esc(op) + ((q.options || []).indexOf(op) < 0 ? '<small class="muted">（已移除的選項）</small>' : '') + '</span><div class="bar"><i style="width:' + pct + '%"></i></div><span class="cf-bar-n">' + n + ' 人</span></div>';
      }).join('');
    }
    return h + '</div>';
  }).join('') : '<div class="small muted">還沒有人填。</div>') + '</div>';
  var rows = done.concat(others);
  html += '<div class="drawer-section"><h3>每個人的答案（' + rows.length + '）</h3>' + (rows.length ? '<div class="cf-table-wrap"><table class="list cf-table"><thead><tr><th>姓名</th><th>狀態</th><th>填寫時間</th>' +
    qs.map(function (q) { return '<th>' + esc(q.label) + '</th>'; }).join('') + '<th>任何想說的話</th></tr></thead><tbody>' +
    rows.map(function (s) {
      var r = cfLast(s, f);
      return '<tr><td><button class="link" type="button" data-sid="' + esc(s.id) + '">' + esc(s.name) + '</button></td><td>' + esc(s.status) + '</td><td>' + esc(fmtTime(r.t)) + '</td>' +
        qs.map(function (q) { return '<td>' + esc(cfAnswerText((r.ans || {})[q.id])) + '</td>'; }).join('') + '<td>' + esc(r.note || '') + '</td></tr>';
    }).join('') + '</tbody></table></div>' : '<div class="small muted">還沒有人填。</div>') + '</div>';
  if (miss.length) html += '<div class="drawer-section"><h3>還沒填（' + miss.length + '）</h3><div class="small">' + esc(miss.map(function (s) { return s.name; }).join('、')) + '</div></div>';
  d.body.innerHTML = html;
  d.body.addEventListener('click', function (e) {
    var a = e.target.closest('[data-a],[data-sid]');
    if (!a) return;
    if (a.getAttribute('data-sid')) { if (o.openStudent) o.openStudent(a.getAttribute('data-sid')); return; }
    var k = a.getAttribute('data-a');
    if (k === 'copy') (navigator.clipboard ? navigator.clipboard.writeText(o.url) : Promise.reject()).then(function () { toast('已複製表單連結'); }).catch(function () { prompt('表單連結', o.url); });
    if (k === 'csv') {
      function cell(v) { v = String(v === undefined || v === null ? '' : v); if (/^[=+\-@]/.test(v)) v = "'" + v; return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
      var lines = [['姓名', '狀態', 'Email', '小隊', '填寫時間'].concat(qs.map(function (q) { return q.label; })).concat(['任何想說的話']).map(cell).join(',')];
      rows.forEach(function (s) {
        var r = cfLast(s, f);
        lines.push([s.name, s.status, s.email, s.squad === '' || s.squad === undefined ? '' : s.squad, fmtTime(r.t)].concat(qs.map(function (q) { return cfAnswerText((r.ans || {})[q.id]); })).concat([r.note || '']).map(cell).join(','));
      });
      miss.forEach(function (s) { lines.push([s.name, s.status, s.email, s.squad === '' || s.squad === undefined ? '' : s.squad, '（還沒填）'].map(cell).join(',')); });
      var blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
      var link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = (o.prefix ? o.prefix + '-' : '') + f.title.replace(/[\\\/:*?"<>|]/g, '_') + '-回覆.csv';
      document.body.appendChild(link); link.click(); link.remove();
      setTimeout(function () { URL.revokeObjectURL(link.href); }, 2000);
    }
  });
  return d;
}
