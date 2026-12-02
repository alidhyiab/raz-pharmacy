/* RAZ web — dashboard, point of sale, sales list / detail / returns */
(() => {
  const R = window.RAZ, { sb, esc, $, $$ } = R;

  /* ================= home ================= */
  R.views.home = async (v, _a, alive) => {
    const [d, a] = await Promise.all([R.rpc('dashboard'), R.rpc('alerts').catch(() => ({}))]);
    if (!alive()) return;
    R.alerts = a;
    const mx = Math.max(1, ...(d.series || []).map(x => +x.v));
    const card = (k, label, tone) => {
      const n = a[k]?.length || 0;
      return `<a class="card" href="#/alerts/${k}" style="text-decoration:none;color:inherit"><span class="small">${label}</span><b style="font-size:24px" class="${n && tone ? tone : ''}">${n}</b></a>`;
    };
    const s = d.shift;
    v.innerHTML = `<div class="top"><div><h1>${esc(R.st?.name || 'الصيدلية')}</h1><div class="sub">${R.today()} — أهلاً ${esc(R.me.display_name || R.me.username)}</div></div>
      <div class="actions">${R.can('sell') ? '<a class="btn p" href="#/pos">بيع جديد <span class="kbd">Alt+N</span></a>' : ''}</div></div>
      <div class="grid4">
        <div class="card kpi"><span>مبيعات اليوم</span><b>${R.money(d.today_sales)}</b><i>${d.today_count} فاتورة</i></div>
        <div class="card kpi"><span>أمس</span><b>${R.money(d.yesterday)}</b></div>
        ${d.today_profit !== null && d.today_profit !== undefined ? `<div class="card kpi"><span>ربح اليوم التقديري</span><b>${R.money(d.today_profit)}</b></div>` : ''}
        <div class="card kpi"><span>ورديتي</span>${s ? `<b>${R.money(s.expected)}</b><i>المتوقع في الدرج · ${s.invoices} فاتورة</i>` : '<b>—</b><i>لا وردية مفتوحة</i>'}</div>
      </div>
      <div class="grid4">${card('expired', 'وجبات منتهية', 'neg')}${card('near', 'تقترب من الانتهاء', 'neg')}${card('out', 'نفد من المخزون', 'neg')}${card('low', 'تحت الحد الأدنى', '')}</div>
      <div class="row">
        <div class="card" style="flex:2;min-width:300px"><h2>مبيعات آخر 30 يوماً</h2>
          <div class="spark">${(d.series || []).map((x, i, arr) => `<div class="${i === arr.length - 1 ? 'now' : ''}" style="height:${Math.max(2, x.v / mx * 100)}%" title="${x.d}: ${R.money(x.v)}"></div>`).join('')}</div>
          <div class="tot small"><span>${(d.series || [])[0]?.d || ''}</span><span>اليوم</span></div></div>
        <div class="card" style="flex:1;min-width:260px"><h2>الأكثر مبيعاً (30 يوماً)</h2>
          ${(d.top || []).map(x => `<div class="li"><span>${esc(x.label)}</span><b class="num">${R.money(x.v)}</b></div>`).join('') || '<div class="empty">لا مبيعات بعد</div>'}</div>
      </div>`;
  };

  /* ================= point of sale ================= */
  const cart = (R.cart = R.cart || { lines: [], customer: null, method: 'cash', discount: 0 });
  const unitOf = l => l.units.find(u => u.id === l.unit_id) || l.units[0];
  const lineTotal = l => (l.price ?? unitOf(l).price) * l.qty;
  const gross = () => cart.lines.reduce((t, l) => t + lineTotal(l), 0);

  const loadProducts = async ids => {
    const ps = await R.q(sb.from('products').select('id,trade_name,strength,generic_name,base_unit,rx,product_units(id,name,factor,price,is_default)').in('id', ids));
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
      return `<div class="line"><div><b>${esc(l.name)}</b>${l.rx ? ' <span class="tag t-warn">وصفة</span>' : ''}
        <div class="small">المتوفر: ${R.n(Math.floor(l.sellable / u.factor))} ${esc(u.name)}${l.batch_id ? ' · وجبة محددة' : ''}</div>
        <div class="actions" style="margin-top:6px"><select data-unit="${i}">${l.units.map(x => `<option value="${x.id}" ${x.id === l.unit_id ? 'selected' : ''}>${esc(x.name)}${x.factor > 1 ? ' ×' + x.factor : ''}</option>`).join('')}</select>
        ${R.can('edit_price') ? `<input data-price="${i}" type="number" min="0" step="any" value="${l.price ?? u.price}" style="width:110px" title="السعر">` : `<span class="small">${R.money(u.price)}</span>`}</div></div>
        <div style="display:flex;flex-direction:column;align-items:flex-end;gap:6px"><span class="price">${R.money(lineTotal(l))}</span>
        <div class="qty"><button data-dec="${i}" aria-label="إنقاص">−</button><input data-qty="${i}" type="number" min="1" value="${l.qty}"><button data-inc="${i}" aria-label="زيادة">+</button></div>
        <button class="btn d" data-del="${i}" style="min-height:30px;padding:2px 10px">حذف</button></div></div>`;
    }).join('') : '<div class="empty">امسح باركود أو ابحث عن صنف</div>';
    const g = gross(), disc = Math.min(+cart.discount || 0, g);
    const total = Math.max(R.roundStep(g - disc, R.st?.rounding_step || 0), 0);
    $('#sumG').textContent = R.money(g); $('#sumT').textContent = R.money(total);
    $('#sumR').textContent = total - (g - disc) ? R.money(total - (g - disc)) : '—';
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

  R.views.pos = async (v, _a, alive) => {
    const sh = await R.q(sb.from('shifts').select('id,opened_at,opening_cash').eq('cashier_id', R.me.id).eq('status', 'open').maybeSingle());
    if (!alive()) return;
    if (!sh) {
      v.innerHTML = `<div class="top"><h1>نقطة البيع</h1></div><div class="card lockbox"><h2>افتح وردية للبدء</h2>
        <form class="stack" id="osF"><label>النقد الموجود في الدرج الآن<input name="opening" type="number" min="0" step="250" value="0" required></label><button class="btn p">فتح الوردية</button></form></div>`;
      $('#osF').onsubmit = e => { e.preventDefault(); R.busy(e.submitter, async () => { await R.rpc('open_shift', { opening: +e.target.opening.value }); R.toast('فُتحت الوردية'); R.render(); }); };
      return;
    }
    v.innerHTML = `<div class="top"><div><h1>نقطة البيع</h1><div class="sub">وردية مفتوحة منذ ${R.dt(sh.opened_at)}</div></div>
      <div class="actions"><a class="btn" href="#/shift">الوردية</a><a class="btn" href="#/sales">المبيعات</a></div></div>
      <div class="pos"><div class="stack">
        <form id="scanF" class="actions scanbox" autocomplete="off"><input class="scan" id="scanIn" placeholder="امسح الباركود أو اكتب اسم الصنف…" autofocus style="flex:1">
          <button class="btn" type="button" data-cam="#scanIn">📷 كاميرا</button></form>
        <div class="results" id="resBox"></div>
        <div class="card" style="padding:0"><div class="cart" id="cartBox"></div></div>
      </div>
      <div class="card stack" style="position:sticky;top:12px">
        <label>الزبون<div class="actions"><input id="custIn" placeholder="ابحث بالاسم أو الهاتف" style="flex:1" value="${esc(cart.customer?.name || '')}"><button class="btn" id="custNew" type="button">+ جديد</button></div></label>
        <div class="results" id="custRes"></div>
        <div class="seg">${['cash', 'credit', 'wallet'].filter(m => m !== 'credit' || R.can('sell_credit')).map(m => `<button class="btn ${cart.method === m ? 'on' : ''}" data-method="${m}" type="button">${R.METHOD[m]}</button>`).join('')}</div>
        ${cart.method === 'credit' ? `<label>المدفوع الآن (اختياري)<input id="paidNow" type="number" min="0" step="250" value="0"></label>` : ''}
        <label>خصم على الفاتورة (د.ع)<input id="discIn" type="number" min="0" step="250" value="${cart.discount || 0}"></label>
        <div class="tot"><span>المجموع</span><b id="sumG">0</b></div>
        <div class="tot small"><span>التقريب</span><span id="sumR">—</span></div>
        <div class="tot"><span>الصافي</span><span class="big" id="sumT">0</span></div>
        <button class="btn p" id="payBtn" style="min-height:52px;font-size:18px">إتمام البيع</button>
        <button class="btn" id="clrBtn" type="button">تفريغ الفاتورة</button>
      </div></div>`;
    drawCart();

    const scanIn = $('#scanIn'), resBox = $('#resBox');
    let t = null;
    const search = async text => {
      const q = text.trim(); if (q.length < 2) { resBox.innerHTML = ''; return; }
      const like = `%${q.replace(/[%_,()]/g, ' ')}%`;
      const ps = await R.q(sb.from('products').select('id').eq('is_active', true).or(`trade_name.ilike.${like},generic_name.ilike.${like}`).order('trade_name').limit(12));
      if (scanIn.value.trim() !== q) return;
      const list = ps.length ? await loadProducts(ps.map(p => p.id)) : [];
      resBox.innerHTML = list.map(p => `<button class="res" data-pid="${p.id}"><span><b>${esc(R.pname(p))}</b> <span class="small">${esc(p.generic_name)}</span></span>
        <span class="small">${p.stock.sellable > 0 ? `متوفر ${R.n(p.stock.sellable)} ${esc(p.base_unit)}` : '<span class="neg">غير متوفر</span>'} · ${R.money((p.product_units.find(u => u.is_default) || p.product_units[0])?.price)}</span></button>`).join('') || '<div class="small">لا نتائج. أضف الصنف من صفحة الأصناف أو الدليل.</div>';
      resBox._list = list;
    };
    scanIn.oninput = () => { clearTimeout(t); t = setTimeout(() => search(scanIn.value).catch(R.err), 250); };
    $('#scanF').onsubmit = async e => {
      e.preventDefault(); const raw = scanIn.value.trim(); if (!raw) return;
      try {
        const f = await R.findByCode(raw);
        if (f.product_id) {
          const [p] = await loadProducts([f.product_id]); addToCart(p, f.unit_id, f.batch_id);
          scanIn.value = ''; resBox.innerHTML = ''; scanIn.focus(); return;
        }
        if (resBox._list?.length === 1) { addToCart(resBox._list[0]); scanIn.value = ''; resBox.innerHTML = ''; return; }
        if (/^\d{8,14}$/.test(f.key) || f.kind !== 'other') R.toast('باركود غير معروف. اربطه بصنف من صفحة الأصناف أو الدليل', 'warn');
        else await search(raw);
      } catch (er) { R.err(er); }
    };
    resBox.onclick = e => { const b = e.target.closest('[data-pid]'); if (!b) return; addToCart(resBox._list.find(p => p.id === b.dataset.pid)); scanIn.value = ''; resBox.innerHTML = ''; scanIn.focus(); };

    const box = $('#cartBox');
    box.onclick = e => {
      const i = +(e.target.dataset.inc ?? e.target.dataset.dec ?? e.target.dataset.del ?? -1); if (i < 0) return;
      if ('inc' in e.target.dataset) cart.lines[i].qty++;
      if ('dec' in e.target.dataset) cart.lines[i].qty = Math.max(1, cart.lines[i].qty - 1);
      if ('del' in e.target.dataset) cart.lines.splice(i, 1);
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
    $('#clrBtn').onclick = () => { cart.lines = []; cart.discount = 0; cart.customer = null; R.views.pos(v, [], alive); };
    $('#payBtn').onclick = e => pay(e.currentTarget);

    const custIn = $('#custIn'), custRes = $('#custRes'); let ct = null;
    custIn.oninput = () => {
      cart.customer = null; clearTimeout(ct);
      ct = setTimeout(async () => {
        const q = custIn.value.trim(); if (q.length < 2) { custRes.innerHTML = ''; return; }
        const like = `%${q.replace(/[%_,()]/g, ' ')}%`;
        const cs = await R.q(sb.from('customers').select('id,name,phone,credit_limit').eq('is_active', true).or(`name.ilike.${like},phone.ilike.${like}`).limit(8));
        custRes.innerHTML = cs.map(c => `<button class="res" data-cid="${c.id}"><b>${esc(c.name)}</b><span class="small ltr">${esc(c.phone)}</span></button>`).join('') || '<div class="small">لا يوجد. اضغط «+ جديد».</div>';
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
