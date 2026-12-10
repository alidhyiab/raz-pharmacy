/* RAZ web — dashboard, point of sale, sales list / detail / returns */
(() => {
  const R = window.RAZ, { sb, esc, $, $$ } = R;

  /* ================= home ================= */
  const sparkPath = vals => {
    if (!vals.length) return '';
    const mx = Math.max(...vals), mn = Math.min(...vals);
    return vals.map((v, i) => (i ? 'L' : 'M') + (vals.length > 1 ? i * 120 / (vals.length - 1) : 60).toFixed(1) + ' ' + (27 - (v - mn) / (mx - mn || 1) * 23).toFixed(1)).join(' ');
  };
  R.views.home = async (v, _a, alive) => {
    const [d, a, recent] = await Promise.all([R.rpc('dashboard'), R.rpc('alerts').catch(() => ({})),
      R.q(sb.from('sales').select('id,number,sold_at,total,payment_method,status,customers(name)').order('sold_at', { ascending: false }).limit(6)).catch(() => [])]);
    if (!alive()) return;
    R.alerts = a;
    const series = d.series || [], vals = series.map(x => +x.v), mx = Math.max(1, ...vals);
    const last7 = vals.slice(-7);
    const delta = (now, before) => { if (!before) return ''; const p = Math.round((now - before) / before * 100); return `<span class="tag ${p >= 0 ? 't-ok' : 't-crit'}">${p >= 0 ? '+' : ''}${p}%</span>`; };
    const s = d.shift;
    const kpi = (ic, label, value, sub, extra = '') => `<div class="card kpi"><span><i class="ico">${R.icon(ic, 's')}</i>${label}${extra ? `<i style="margin-inline-start:auto">${extra}</i>` : ''}</span><b>${value}</b><i>${sub}</i>
      <svg class="sp" viewBox="0 0 120 30" preserveAspectRatio="none" aria-hidden="true"><path d="${sparkPath(last7)}" fill="none" stroke="var(--acc)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg></div>`;
    const al = (k, cls, title, sub) => { const n = a[k]?.length || 0; return n ? `<a class="alertrow ${cls}" href="#/alerts/${k}"><span class="n">${n}</span><div><b>${title}</b><small>${sub}</small></div>${R.icon('chevron-left', 's')}</a>` : ''; };
    const near = (a.near || [])[0];
    const alerts = al('expired', 'a-crit', 'وجبات منتهية الصلاحية', 'أخرجها من الرفوف وسجّل إتلافاً')
      + al('near', 'a-warn', 'تقترب من الانتهاء', near ? `أقربها ${near.name} — بعد ${R.daysTo(near.expiry)} يوماً` : '')
      + al('out', 'a-crit', 'نفد من المخزون', 'أصناف رصيدها صفر') + al('low', 'a-info', 'تحت الحد الأدنى', 'وقت إعادة الطلب')
      + al('overdue', 'a-mute', 'ديون متأخرة', 'زبائن تجاوزوا مهلة السداد') + al('supplier', 'a-mute', 'مستحقات موردين', 'فواتير حان دفعها');
    const top = d.top || [], tmx = Math.max(1, ...top.map(x => +x.v));
    const hour = new Date().getHours();
    v.innerHTML = `<div class="top"><div><h1>${hour < 12 ? 'صباح الخير' : 'مساء الخير'}، ${esc(R.me.display_name || R.me.username)}</h1>
        <div class="sub">${new Date().toLocaleDateString('ar-IQ-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</div></div></div>
      <div class="grid4">
        ${kpi('banknote', 'مبيعات اليوم', R.money(d.today_sales), `${d.today_count} فاتورة · أمس ${R.money(d.yesterday)}`, delta(+d.today_sales, +d.yesterday))}
        ${kpi('receipt', 'عدد الفواتير', R.n(d.today_count), 'اليوم')}
        ${d.today_profit !== null && d.today_profit !== undefined ? kpi('trending-up', 'الربح التقديري', R.money(d.today_profit), 'بعد كلفة البضاعة') : ''}
        ${kpi('wallet', 'ورديتي', s ? R.money(s.expected) : '—', s ? `المتوقع في الدرج · ${s.invoices} فاتورة` : 'لا وردية مفتوحة')}
      </div>
      <div class="row">
        <div class="card" style="flex:2 1 520px"><div class="tot"><h2>المبيعات — آخر 30 يوماً</h2><span class="tag t-ok">${R.money(vals.reduce((t, x) => t + x, 0))}</span></div>
          <div class="spark">${series.map((x, i, arr) => `<div class="${i === arr.length - 1 ? 'now' : ''}" style="height:${Math.max(2, x.v / mx * 100)}%" title="${x.d}: ${R.money(x.v)}"></div>`).join('')}</div>
          <div class="tot small"><span>${series[0]?.d || ''}</span><span>اليوم</span></div></div>
        <div class="card" style="flex:1 1 300px"><h2>تحتاج انتباهك</h2>
          ${alerts || `<div class="empty">${R.icon('circle-check')}كل شيء على ما يرام</div>`}</div>
      </div>
      <div class="row">
        <div class="card" style="flex:2 1 520px;padding:18px 0 6px"><div class="tot" style="padding:0 20px"><h2>آخر الفواتير</h2><a href="#/sales" class="small">عرض الكل</a></div>
          <div style="overflow-x:auto"><table><tr><th>الرقم</th><th>الوقت</th><th>الزبون</th><th>الدفع</th><th class="n">المبلغ</th></tr>
          ${recent.map(r => `<tr class="click" data-href="#/sales/${r.id}"><td class="ltr" style="font-weight:600">${esc(r.number)}</td><td class="num small">${R.dt(r.sold_at).slice(11)}</td><td>${esc(r.customers?.name || '—')}</td>
            <td><span class="tag ${{ cash: 't-ok', credit: 't-warn', wallet: 't-info' }[r.payment_method] || ''}">${R.METHOD[r.payment_method]}</span>${r.status === 'cancelled' ? ' <span class="tag t-crit">ملغاة</span>' : ''}</td><td class="n" style="font-weight:600">${R.money(r.total)}</td></tr>`).join('') || `<tr><td colspan="5"><div class="empty">${R.icon('receipt')}لا فواتير بعد</div></td></tr>`}</table></div></div>
        <div class="card" style="flex:1 1 300px"><h2>الأكثر مبيعاً</h2>
          ${top.map(x => `<div class="stack" style="gap:6px"><div class="tot"><span class="ltr" style="font-weight:500">${esc(x.label)}</span><span class="small num">${R.money(x.v)}</span></div><div class="meter"><i style="width:${x.v / tmx * 100}%"></i></div></div>`).join('') || `<div class="empty">${R.icon('chart-column')}لا مبيعات بعد</div>`}</div>
      </div>`;
    v.onclick = e => { const tr = e.target.closest('[data-href]'); if (tr) location.hash = tr.dataset.href; };
  };

  /* ================= point of sale ================= */
  const cart = (R.cart = R.cart || { lines: [], customer: null, method: 'cash', discount: 0 });
  const unitOf = l => l.units.find(u => u.id === l.unit_id) || l.units[0];
  const lineTotal = l => (l.price ?? unitOf(l).price) * l.qty;
  const gross = () => cart.lines.reduce((t, l) => t + lineTotal(l), 0);

  const loadProducts = async ids => {
    const ps = await R.q(sb.from('products').select('id,trade_name,strength,generic_name,dosage_form,base_unit,rx,product_units(id,name,factor,price,is_default)').in('id', ids));
    const st = await R.q(sb.from('v_product_stock').select('product_id,qty,sellable,nearest').in('product_id', ids));
    return ps.map(p => ({ ...p, stock: st.find(s => s.product_id === p.id) || { sellable: 0, qty: 0 } }));
  };
  const addToCart = (p, unit_id, batch_id) => {
    const units = [...p.product_units].sort((a, b) => a.factor - b.factor);
    const def = unit_id || (units.find(u => u.is_default) || units[0])?.id;
    if (!units.length) return R.toast('هذا الصنف بلا وحدة بيع؛ عدّله من صفحة الأصناف', 'warn');
    const ex = cart.lines.find(l => l.product_id === p.id && l.unit_id === def && (l.batch_id || null) === (batch_id || null));
    if (ex) ex.qty += 1;
    else cart.lines.push({ product_id: p.id, name: R.pname(p), rx: p.rx, units, unit_id: def, qty: 1, price: null, batch_id: batch_id || null, sellable: p.stock.sellable, base: p.base_unit });
    if (p.stock.sellable <= 0) R.toast(`تنبيه: لا رصيد صالح للبيع من ${R.pname(p)}`, 'warn');
    if (p.rx) R.toast('صنف يحتاج وصفة طبية', 'warn');
    drawCart();
  };

  const drawCart = () => {
    const box = $('#cartBox'); if (!box) return;
    box.innerHTML = cart.lines.length ? cart.lines.map((l, i) => {
      const u = unitOf(l);
      return `<div class="line"><div class="stack" style="gap:4px"><b class="ltr" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(l.name)}</b>
        <div class="actions" style="gap:6px"><select data-unit="${i}" aria-label="الوحدة">${l.units.map(x => `<option value="${x.id}" ${x.id === l.unit_id ? 'selected' : ''}>${esc(x.name)}${x.factor > 1 ? ' ×' + x.factor : ''}</option>`).join('')}</select>
        ${R.can('edit_price') ? `<input data-price="${i}" type="number" min="0" step="any" value="${l.price ?? u.price}" style="width:96px;padding:4px 8px;font-size:13px" aria-label="السعر">` : `<span class="small num">${R.money(u.price)}</span>`}
        ${l.rx ? '<span class="tag t-info">وصفة</span>' : ''}</div>
        <span class="small">المتوفر ${R.n(Math.floor(l.sellable / u.factor))} ${esc(u.name)}${l.batch_id ? ' · وجبة محددة' : ''}</span></div>
        <div class="stack" style="gap:6px;align-items:flex-end"><span class="price">${R.money(lineTotal(l))}</span>
        <div class="qty"><button data-dec="${i}" aria-label="إنقاص">−</button><input data-qty="${i}" type="number" min="1" value="${l.qty}" aria-label="الكمية"><button data-inc="${i}" aria-label="زيادة">+</button></div>
        <button class="iconbtn" data-del="${i}" aria-label="حذف السطر" style="width:30px;height:30px;color:var(--crit)">${R.icon('trash-2', 's')}</button></div></div>`;
    }).join('') : `<div class="empty">${R.icon('scan-barcode')}امسح باركود أو اختر صنفاً</div>`;
    const g = gross(), disc = Math.min(+cart.discount || 0, g);
    const total = Math.max(R.roundStep(g - disc, R.st?.rounding_step || 0), 0);
    $('#sumG').textContent = R.money(g); $('#sumT').textContent = R.money(total);
    $('#sumR').textContent = total - (g - disc) ? R.money(total - (g - disc)) : '—';
    $('#cartN').textContent = cart.lines.length ? `${cart.lines.length} صنف` : '';
    $('#payBtn').disabled = !cart.lines.length;
    cart._total = total;
  };

  const receiptHtml = async id => {
    const s = await R.q(sb.from('sales').select('*,customers(name),profiles!sales_cashier_id_fkey(display_name,username),sale_items(qty,unit_price,net_value,products(trade_name,strength),product_units(name))').eq('id', id).single());
    const st = R.st || {};
    return `<div class="rc" style="width:${st.receipt_width_mm || 80}mm"><h1>${esc(st.name)}</h1>
      <div class="c">${esc(st.address)}${st.phone ? ' · ' + esc(st.phone) : ''}</div><hr>
      <div class="t"><span>فاتورة ${esc(s.number)}</span><span>${R.dt(s.sold_at)}</span></div>
      <div class="t"><span>الكاشير: ${esc(s.profiles?.display_name || s.profiles?.username || '')}</span><span>${R.METHOD[s.payment_method]}</span></div>
      ${s.customers ? `<div>الزبون: ${esc(s.customers.name)}</div>` : ''}
      <table><tr><th>الصنف</th><th>كمية</th><th>المبلغ</th></tr>${s.sale_items.map(i => `<tr><td>${esc(R.pname(i.products))}</td><td>${i.qty} ${esc(i.product_units?.name || '')}</td><td class="n">${R.n(i.unit_price * i.qty)}</td></tr>`).join('')}</table>
      <div class="t"><span>المجموع</span><span>${R.n(s.subtotal)}</span></div>
      ${+s.discount ? `<div class="t"><span>الخصم</span><span>${R.n(s.discount)}</span></div>` : ''}
      ${+s.rounding ? `<div class="t"><span>التقريب</span><span>${R.n(s.rounding)}</span></div>` : ''}
      <div class="t" style="font-size:15px;font-weight:700"><span>الصافي</span><span>${R.money(s.total)}</span></div>
      ${s.status === 'cancelled' ? '<div class="c"><b>— ملغاة —</b></div>' : ''}
      <hr><div class="c">${esc(st.receipt_footer || '')}</div></div>`;
  };
  R.showReceipt = async id => {
    const html = await receiptHtml(id);
    const sh = R.modal(`<div class="tot"><h2>الفاتورة</h2><div class="actions"><button class="btn p" id="rcPrint">طباعة</button><button class="btn" data-close-btn>إغلاق</button></div></div>${html}`);
    sh.querySelector('#rcPrint').onclick = () => R.print(html);
  };

  const pay = async btn => {
    if (!cart.lines.length) return;
    if (cart.method === 'credit' && !cart.customer) return R.toast('اختر الزبون للبيع الآجل', 'warn');
    const body = {
      method: cart.method, discount: +cart.discount || 0, customer_id: cart.customer?.id || null,
      items: cart.lines.map(l => ({ product_id: l.product_id, unit_id: l.unit_id, qty: l.qty, ...(l.price !== null && R.can('edit_price') ? { price: l.price } : {}), ...(l.batch_id ? { batch_id: l.batch_id } : {}) })),
    };
    if (cart.method === 'credit') body.paid = +($('#paidNow')?.value || 0);
    const send = async () => {
      try { return await R.rpc('post_sale', { p: body }); }
      catch (e) {
        if (/موافقة المالك/.test(e.message)) {
          const a = await R.ask(e.message, `<label>اسم المستخدم للمالك<input name="username" required dir="ltr" autocomplete="off"></label><label>رمز الموافقة<input name="pin" type="password" inputmode="numeric" required dir="ltr" autocomplete="off"></label>`, 'موافقة وإتمام البيع');
          if (!a) return null;
          body.approver = { username: a.username.trim().toLowerCase(), pin: a.pin };
          return await R.rpc('post_sale', { p: body });
        }
        throw e;
      }
    };
    await R.busy(btn, async () => {
      const r = await send(); if (!r) return;
      cart.lines = []; cart.discount = 0; cart.customer = null; cart.method = 'cash';
      R.toast(`تم البيع: ${r.number} — ${R.money(r.total)}`);
      await R.views.pos($('#view'), [], () => true);
      R.showReceipt(r.id);
    });
  };

  const pcard = p => {
    const u = (p.product_units.find(x => x.is_default) || p.product_units[0]);
    const n = p.stock.sellable, d = p.stock.nearest ? R.daysTo(p.stock.nearest) : null;
    const st = n <= 0 ? ['t-crit', 'نفد'] : d !== null && d <= 90 ? ['t-warn', `تنتهي بعد ${d} يوماً`] : ['', `${R.n(n)} ${esc(p.base_unit)}`];
    return `<button class="pcard" data-pid="${p.id}"><span class="top2"><span>${esc(p.dosage_form || '')}</span>${p.rx ? '<span class="tag t-info">وصفة</span>' : ''}</span>
      <b>${esc(R.pname(p))}</b><span class="bot"><span class="tag ${st[0]}" style="${st[0] ? '' : 'background:var(--soft);color:var(--mute)'}">${st[1]}</span><span class="pr">${u ? R.n(u.price) : '—'}</span></span></button>`;
  };
  R.views.pos = async (v, _a, alive) => {
    const sh = await R.q(sb.from('shifts').select('id,opened_at,opening_cash').eq('cashier_id', R.me.id).eq('status', 'open').maybeSingle());
    if (!alive()) return;
    if (!sh) {
      v.innerHTML = `<div class="card lockbox"><span class="avatar" style="width:52px;height:52px">${R.icon('clock', 'l')}</span><h2 style="font-size:20px">افتح وردية للبدء</h2><p class="sub" style="margin:0">اكتب النقد الموجود في الدرج الآن. عند الإغلاق يقارن البرنامج المتوقع بالمعدود.</p>
        <form class="stack" id="osF"><label>النقد في الدرج (د.ع)<input name="opening" type="number" min="0" step="250" value="0" required></label><button class="btn p" style="min-height:48px">فتح الوردية</button></form></div>`;
      $('#osF').onsubmit = e => { e.preventDefault(); R.busy(e.submitter, async () => { await R.rpc('open_shift', { opening: +e.target.opening.value }); R.toast('فُتحت الوردية'); R.render(); }); };
      return;
    }
    v.innerHTML = `<div class="pos"><div class="stack">
        <div class="top"><div><h1>نقطة البيع</h1><div class="sub">وردية مفتوحة منذ ${R.dt(sh.opened_at)}</div></div>
          <div class="actions"><a class="btn" href="#/shift">${R.icon('clock', 's')}الوردية</a><a class="btn" href="#/sales">${R.icon('receipt', 's')}المبيعات</a></div></div>
        <form id="scanF" class="scanbox" autocomplete="off"><div class="scanwrap">${R.icon('scan-barcode')}<input class="scan" id="scanIn" placeholder="امسح الباركود أو اكتب اسم الصنف…" autofocus aria-label="امسح الباركود أو ابحث"></div>
          <button class="btn" type="button" data-cam="#scanIn" style="height:56px;border-radius:14px">${R.icon('camera')}كاميرا</button></form>
        <div class="tot"><h2 id="gridTitle">أصناف متوفرة</h2><span class="small">اضغط على الصنف لإضافته · <span class="kbd">F2</span> للبحث</span></div>
        <div class="prodgrid" id="grid"><div class="skel" style="grid-column:1/-1"><i class="h"></i></div></div>
      </div>
      <div class="card cartcard">
        <div class="tot"><h2>الفاتورة الحالية</h2><span class="small" id="cartN"></span></div>
        <div class="cart" id="cartBox"></div>
        <label><span>الزبون <span class="kbd">F6</span></span><div class="actions" style="flex-wrap:nowrap"><input id="custIn" placeholder="اختياري — الاسم أو الهاتف" style="flex:1" value="${esc(cart.customer?.name || '')}"><button class="iconbtn" id="custNew" type="button" aria-label="زبون جديد" title="زبون جديد" style="height:42px;width:42px">${R.icon('user-plus', 's')}</button></div></label>
        <div class="results" id="custRes"></div>
        <div class="seg" role="group" aria-label="طريقة الدفع">${['cash', 'credit', 'wallet'].filter(m => m !== 'credit' || R.can('sell_credit')).map(m => `<button class="btn ${cart.method === m ? 'on' : ''}" data-method="${m}" type="button">${R.METHOD[m]}</button>`).join('')}</div>
        ${cart.method === 'credit' ? `<label>المدفوع الآن (اختياري)<input id="paidNow" type="number" min="0" step="250" value="0"></label>` : ''}
        <label><span>خصم على الفاتورة (د.ع) <span class="kbd">F4</span></span><input id="discIn" type="number" min="0" step="250" value="${cart.discount || 0}"></label>
        <div class="stack" style="gap:6px;border-top:1px dashed var(--line);padding-top:10px">
          <div class="tot small"><span>المجموع</span><span class="num" id="sumG">0</span></div>
          <div class="tot small"><span>التقريب</span><span class="num" id="sumR">—</span></div>
          <div class="tot"><span style="font-weight:600">الصافي</span><span class="big" id="sumT">0</span></div></div>
        <button class="btn p paybtn" id="payBtn">إتمام البيع <span class="kbd">F12</span></button>
        <div class="tot"><button class="btn" id="clrBtn" type="button" style="min-height:34px">${R.icon('x', 's')}تفريغ <span class="kbd">Esc</span></button><span class="keys"><span>Alt+N بيع جديد</span></span></div>
      </div></div>`;
    drawCart();

    const scanIn = $('#scanIn'), grid = $('#grid');
    let t = null, list = [];
    const showGrid = (ps, title) => { list = ps; $('#gridTitle').textContent = title; grid.innerHTML = ps.map(pcard).join('') || `<div class="empty" style="grid-column:1/-1">${R.icon('search')}لا نتائج. أضف الصنف من صفحة الأصناف أو الدليل.</div>`; };
    const quick = async () => {
      const st = await R.q(sb.from('v_product_stock').select('product_id').gt('sellable', 0).order('sellable', { ascending: false }).limit(12)).catch(() => []);
      const ps = st.length ? await loadProducts(st.map(x => x.product_id)) : [];
      if (!scanIn.value.trim() && alive()) showGrid(ps, ps.length ? 'أصناف متوفرة' : 'لا أصناف بعد');
    };
    const search = async text => {
      const q = text.trim(); if (q.length < 2) return quick();
      const like = `%${q.replace(/[%_,()]/g, ' ').replace(/[iy]/gi, '_')}%`;
      const ps = await R.q(sb.from('products').select('id').eq('is_active', true).or(`trade_name.ilike.${like},generic_name.ilike.${like}`).order('trade_name').limit(16));
      if (scanIn.value.trim() !== q) return;
      showGrid(ps.length ? await loadProducts(ps.map(p => p.id)) : [], `نتائج «${q}»`);
    };
    quick().catch(R.err);
    scanIn.oninput = () => { clearTimeout(t); t = setTimeout(() => search(scanIn.value).catch(R.err), 220); };
    $('#scanF').onsubmit = async e => {
      e.preventDefault(); const raw = scanIn.value.trim(); if (!raw) return;
      try {
        const f = await R.findByCode(raw);
        if (f.product_id) { const [p] = await loadProducts([f.product_id]); addToCart(p, f.unit_id, f.batch_id); scanIn.value = ''; quick(); scanIn.focus(); return; }
        if (list.length === 1 && scanIn.value.trim().length > 1) { addToCart(list[0]); scanIn.value = ''; quick(); return; }
        if (/^\d{8,14}$/.test(f.key) || f.kind !== 'other') {
          scanIn.value = '';
          const r = await R.resolveCode(raw);
          if (r?.product_id) { const [p] = await loadProducts([r.product_id]); addToCart(p, r.unit_id); quick(); }
        } else await search(raw);
      } catch (er) { R.err(er); }
    };
    grid.onclick = e => { const b = e.target.closest('[data-pid]'); if (!b) return; addToCart(list.find(p => p.id === b.dataset.pid)); scanIn.focus(); };

    const box = $('#cartBox');
    box.onclick = e => {
      const el = e.target.closest('[data-inc],[data-dec],[data-del]'); if (!el) return;
      const i = +(el.dataset.inc ?? el.dataset.dec ?? el.dataset.del);
      if ('inc' in el.dataset) cart.lines[i].qty++;
      if ('dec' in el.dataset) cart.lines[i].qty = Math.max(1, cart.lines[i].qty - 1);
      if ('del' in el.dataset) cart.lines.splice(i, 1);
      drawCart();
    };
    box.onchange = e => {
      const d = e.target.dataset;
      if (d.unit) { const l = cart.lines[+d.unit]; l.unit_id = e.target.value; l.price = null; }
      if (d.price) cart.lines[+d.price].price = Math.max(0, +e.target.value);
      if (d.qty) cart.lines[+d.qty].qty = Math.max(1, Math.floor(+e.target.value) || 1);
      drawCart();
    };
    $('#discIn').oninput = e => { cart.discount = Math.max(0, +e.target.value || 0); drawCart(); };
    $$('[data-method]').forEach(b => { b.onclick = () => { cart.method = b.dataset.method; R.views.pos(v, [], alive); }; });
    const clear = () => { cart.lines = []; cart.discount = 0; cart.customer = null; R.views.pos(v, [], alive); };
    $('#clrBtn').onclick = clear;
    $('#payBtn').onclick = e => pay(e.currentTarget);
    document.onkeydown = e => {
      if (!$('#scanIn') || $('#modal').innerHTML) return;
      if (e.key === 'F12') { e.preventDefault(); $('#payBtn').click(); }
      if (e.key === 'F4') { e.preventDefault(); $('#discIn').focus(); $('#discIn').select(); }
      if (e.key === 'F6') { e.preventDefault(); $('#custIn').focus(); }
      if (e.key === 'Escape' && cart.lines.length && !e.target.matches('input:not(#scanIn)')) { e.preventDefault(); clear(); }
    };

    const custIn = $('#custIn'), custRes = $('#custRes'); let ct = null;
    custIn.oninput = () => {
      cart.customer = null; clearTimeout(ct);
      ct = setTimeout(async () => {
        const q = custIn.value.trim(); if (q.length < 2) { custRes.innerHTML = ''; return; }
        const like = `%${q.replace(/[%_,()]/g, ' ')}%`;
        const cs = await R.q(sb.from('customers').select('id,name,phone,credit_limit').eq('is_active', true).or(`name.ilike.${like},phone.ilike.${like}`).limit(8));
        custRes.innerHTML = cs.map(c => `<button class="res" data-cid="${c.id}"><span class="actions">${R.icon('circle-user', 's')}<b>${esc(c.name)}</b></span><span class="small ltr">${esc(c.phone)}</span></button>`).join('') || '<div class="small">لا يوجد. اضغط «+ جديد».</div>';
        custRes._list = cs;
      }, 250);
    };
    custRes.onclick = e => { const b = e.target.closest('[data-cid]'); if (!b) return; cart.customer = custRes._list.find(c => c.id === b.dataset.cid); custIn.value = cart.customer.name; custRes.innerHTML = ''; };
    $('#custNew').onclick = async () => {
      const a = await R.ask('زبون جديد', `<label>الاسم<input name="name" required value="${esc(custIn.value)}"></label><label>الهاتف<input name="phone" dir="ltr"></label>`);
      if (!a) return;
      try { const [c] = await R.q(sb.from('customers').insert({ name: a.name, phone: a.phone || '' }).select()); cart.customer = c; custIn.value = c.name; R.toast('أُضيف الزبون'); } catch (er) { R.err(er); }
    };
  };

  /* ================= sales ================= */
  R.views.sales = async (v, [id], alive) => {
    if (id) return saleDetail(v, id, alive);
    const p = new URLSearchParams(location.hash.split('?')[1] || '');
    const d1 = p.get('d1') || R.addDays(R.today(), -6), d2 = p.get('d2') || R.today(), qn = p.get('q') || '';
    let q = sb.from('sales').select('id,number,sold_at,total,payment_method,status,customers(name),profiles!sales_cashier_id_fkey(display_name,username)')
      .gte('sold_at', d1).lt('sold_at', R.addDays(d2, 1)).order('sold_at', { ascending: false }).limit(300);
    if (qn) q = q.ilike('number', `%${qn}%`);
    if (!R.can('cancel_sales') && !R.can('reports_finance')) q = q.eq('cashier_id', R.me.id);
    const rows = await R.q(q); if (!alive()) return;
    const tot = rows.filter(r => r.status === 'posted').reduce((t, r) => t + +r.total, 0);
    v.innerHTML = `<div class="top"><div><h1>المبيعات</h1><div class="sub">${rows.length} فاتورة · ${R.money(tot)}</div></div></div>
      <form class="toolbar" id="sf"><label>من<input type="date" name="d1" value="${d1}"></label><label>إلى<input type="date" name="d2" value="${d2}"></label>
        <label class="grow">رقم الفاتورة<input name="q" value="${esc(qn)}" dir="ltr"></label><button class="btn">عرض</button></form>
      <div class="tbl"><table><tr><th>الرقم</th><th>الوقت</th><th>الزبون</th><th>الدفع</th><th class="hide-s">الكاشير</th><th class="n">المبلغ</th><th></th></tr>
      ${rows.map(r => `<tr class="click" data-href="#/sales/${r.id}"><td class="ltr">${esc(r.number)}</td><td>${R.dt(r.sold_at)}</td><td>${esc(r.customers?.name || '—')}</td><td>${R.METHOD[r.payment_method]}</td>
        <td class="hide-s">${esc(r.profiles?.display_name || r.profiles?.username || '')}</td><td class="n">${R.money(r.total)}</td><td>${r.status === 'cancelled' ? '<span class="tag t-crit">ملغاة</span>' : ''}</td></tr>`).join('') || '<tr><td colspan="7" class="empty">لا مبيعات في هذه المدة</td></tr>'}</table></div>`;
    $('#sf').onsubmit = e => { e.preventDefault(); location.hash = '#/sales?' + new URLSearchParams(new FormData(e.target)); };
    v.onclick = e => { const tr = e.target.closest('[data-href]'); if (tr) location.hash = tr.dataset.href; };
  };

  const saleDetail = async (v, id, alive) => {
    const s = await R.q(sb.from('sales').select('*,customers(name,phone),sale_items(id,qty,unit_price,base_qty,net_value,cost_total,products(trade_name,strength,base_unit),product_units(name,factor)),returns(id,number,returned_at,total,refund_method,reason)').eq('id', id).single());
    const ri = await R.q(sb.from('return_items').select('sale_item_id,base_qty').in('sale_item_id', s.sale_items.map(i => i.id)));
    if (!alive()) return;
    const back = i => ri.filter(r => r.sale_item_id === i.id).reduce((t, r) => t + r.base_qty, 0);
    const left = s.payment_method === 'credit' ? await R.rpc('sale_left', { s: id }).catch(() => null) : null;
    v.innerHTML = `<div class="top"><div><h1>فاتورة <span class="ltr">${esc(s.number)}</span></h1><div class="sub">${R.dt(s.sold_at)} · ${R.METHOD[s.payment_method]}${s.customers ? ' · ' + esc(s.customers.name) : ''}</div></div>
      <div class="actions"><button class="btn" id="rcB">الإيصال</button>
        ${s.status === 'posted' && R.can('returns') ? '<button class="btn" id="retB">إرجاع أصناف</button>' : ''}
        ${s.status === 'posted' && R.can('cancel_sales') ? '<button class="btn d" id="canB">إلغاء الفاتورة</button>' : ''}
        <a class="btn" href="#/sales">رجوع</a></div></div>
      ${s.status === 'cancelled' ? `<div class="msg err">ملغاة: ${esc(s.cancel_reason)}</div>` : ''}
      <div class="tbl"><table><tr><th>الصنف</th><th class="n">الكمية</th><th class="n">السعر</th><th class="n">الصافي</th>${R.can('view_cost') ? '<th class="n">الكلفة</th>' : ''}<th class="n">مُرجع</th></tr>
      ${s.sale_items.map(i => `<tr><td>${esc(R.pname(i.products))}</td><td class="n">${i.qty} ${esc(i.product_units?.name)}</td><td class="n">${R.n(i.unit_price)}</td><td class="n">${R.n(i.net_value)}</td>${R.can('view_cost') ? `<td class="n">${R.n(i.cost_total)}</td>` : ''}<td class="n">${back(i) ? back(i) + ' ' + esc(i.products.base_unit) : '—'}</td></tr>`).join('')}</table></div>
      <div class="card"><dl class="kv"><dt>المجموع</dt><dd>${R.money(s.subtotal)}</dd><dt>الخصم</dt><dd>${R.money(s.discount)}</dd><dt>التقريب</dt><dd>${R.money(s.rounding)}</dd><dt>الصافي</dt><dd><b>${R.money(s.total)}</b></dd>
        ${left !== null ? `<dt>المتبقي على الزبون</dt><dd class="${left > 0 ? 'neg' : ''}">${R.money(left)}</dd><dt>تاريخ الاستحقاق</dt><dd>${R.d(s.due_date)}</dd>` : ''}</dl></div>
      ${s.returns.length ? `<h2>المرتجعات</h2><div class="tbl"><table><tr><th>الرقم</th><th>التاريخ</th><th>السبب</th><th>الاسترداد</th><th class="n">القيمة</th></tr>${s.returns.map(r => `<tr><td class="ltr">${esc(r.number)}</td><td>${R.dt(r.returned_at)}</td><td>${esc(r.reason)}</td><td>${R.METHOD[r.refund_method] || r.refund_method}</td><td class="n">${R.money(r.total)}</td></tr>`).join('')}</table></div>` : ''}`;
    $('#rcB').onclick = () => R.showReceipt(id);
    $('#canB') && ($('#canB').onclick = async () => {
      const a = await R.ask('إلغاء الفاتورة بالكامل وإرجاع الكمية للمخزون', '<label class="full">السبب<input name="reason" required></label>', 'إلغاء الفاتورة');
      if (a) R.busy(null, async () => { await R.rpc('cancel_sale', { s: id, reason: a.reason }); R.toast('أُلغيت الفاتورة'); R.render(); });
    });
    $('#retB') && ($('#retB').onclick = () => {
      const sh = R.modal(`<h2>إرجاع أصناف</h2><p class="note">الكمية بالوحدة الصغرى (${esc(s.sale_items[0]?.products.base_unit || '')}).</p>
        <form class="stack" id="rf">${s.sale_items.map(i => { const can = i.base_qty - back(i); return `<div class="li"><span>${esc(R.pname(i.products))} <span class="small">(يمكن ${can})</span></span>
          <span class="actions"><input type="number" name="q_${i.id}" min="0" max="${can}" value="0" style="width:80px" ${can ? '' : 'disabled'}><label class="chk"><input type="checkbox" name="r_${i.id}" checked> يعود للمخزون</label></span></div>`; }).join('')}
          <label>السبب<input name="reason" required></label>
          <label>الاسترداد<select name="refund"><option value="cash">نقداً من الدرج</option>${s.customer_id ? '<option value="balance">رصيد للزبون</option>' : ''}</select></label>
          <div class="actions"><button class="btn p">تسجيل المرتجع</button><button class="btn" type="button" data-close-btn>إلغاء</button></div></form>`);
      sh.querySelector('#rf').onsubmit = e => {
        e.preventDefault(); const f = e.target;
        const items = s.sale_items.map(i => ({ sale_item_id: i.id, qty: +(f['q_' + i.id]?.value || 0), restock: !!f['r_' + i.id]?.checked })).filter(x => x.qty > 0);
        if (!items.length) return R.toast('أدخل كمية للإرجاع', 'warn');
        R.busy(e.submitter, async () => { const r = await R.rpc('sale_return', { s: id, items, reason: f.reason.value, refund: f.refund.value }); R.modal(''); R.toast(`سُجل المرتجع ${r.number || ''}`); R.render(); });
      };
    });
  };
})();
