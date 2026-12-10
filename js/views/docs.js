/* RAZ web — purchases and stock documents (transfers, vouchers, counts) */
(() => {
  const R = window.RAZ, { sb, esc, $, $$ } = R;
  const like = q => `%${q.trim().replace(/[%_,()]/g, ' ')}%`;
  const STATUS = { draft: '<span class="tag t-yel">مسودة</span>', posted: '<span class="tag t-ok">معتمدة</span>', cancelled: '<span class="tag t-crit">ملغاة</span>' };

  /* product picker shared by all documents: by name or by any barcode */
  R.pickProduct = () => new Promise(res => {
    const sh = R.modal(`<div class="tot"><h2>اختر الصنف</h2><button class="btn" data-close-btn>إغلاق</button></div>
      <form class="actions" id="ppF"><input class="scan" id="ppIn" placeholder="اسم الصنف أو امسح الباركود" autofocus style="flex:1" autocomplete="off"><button class="btn" type="button" data-cam="#ppIn">${R.icon('camera','s')}</button></form>
      <div class="results" id="ppRes"></div>`);
    const inp = sh.querySelector('#ppIn'), box = sh.querySelector('#ppRes'); let t; let list = [];
    const sel = 'id,trade_name,strength,base_unit,product_units(id,name,factor,price,is_default)';
    const done = p => { R.modal(''); p.product_units.sort((a, b) => a.factor - b.factor); res(p); };
    inp.oninput = () => { clearTimeout(t); t = setTimeout(async () => {
      if (inp.value.trim().length < 2) return;
      list = await R.q(sb.from('products').select(sel).eq('is_active', true).or(`trade_name.ilike.${like(inp.value)},generic_name.ilike.${like(inp.value)}`).order('trade_name').limit(15)).catch(R.err) || [];
      box.innerHTML = list.map(p => `<button class="res" data-id="${p.id}"><b>${esc(R.pname(p))}</b><span class="small">${esc(p.base_unit)}</span></button>`).join('') || '<div class="small">لا نتائج</div>';
    }, 250); };
    sh.querySelector('#ppF').onsubmit = async e => {
      e.preventDefault();
      const f = await R.findByCode(inp.value).catch(() => ({}));
      if (f.product_id) { const p = await R.q(sb.from('products').select(sel).eq('id', f.product_id).single()); p._scan = f; return done(p); }
      if (/^\d{8,14}$/.test(f.key || '') || (f.kind && f.kind !== 'other')) {
        const r = await R.resolveCode(inp.value);
        if (r?.product_id) { const p = await R.q(sb.from('products').select(sel).eq('id', r.product_id).single()); p._scan = { ...f, ...r }; return done(p); }
        return res(null);
      }
      if (list.length === 1) return done(list[0]);
    };
    box.onclick = e => { const b = e.target.closest('[data-id]'); if (b) done(list.find(p => p.id === b.dataset.id)); };
  });

  /* ================= purchases ================= */
  R.views.purchases = async (v, [id], alive) => {
    if (id) return purchaseDoc(v, id, alive);
    const rows = await R.q(sb.from('purchases').select('id,number,invoice_date,supplier_invoice_no,total,consignment_value,status,payment_type,currency,suppliers(name)').order('created_at', { ascending: false }).limit(200));
    if (!alive()) return;
    v.innerHTML = `<div class="top"><h1>المشتريات</h1><div class="actions"><button class="btn p" id="newP">+ فاتورة شراء</button></div></div>
      <div class="tbl"><table><tr><th>الرقم</th><th>التاريخ</th><th>المورد</th><th class="hide-s">رقم فاتورته</th><th>الدفع</th><th class="n">المبلغ</th><th>الحالة</th></tr>
      ${rows.map(r => `<tr class="click" data-href="#/purchases/${r.id}"><td class="ltr">${esc(r.number || '—')}</td><td>${R.d(r.invoice_date)}</td><td>${esc(r.suppliers?.name)}</td><td class="hide-s ltr">${esc(r.supplier_invoice_no)}</td>
        <td>${r.payment_type === 'cash' ? 'نقدي' : 'آجل'}</td><td class="n">${r.status === 'posted' ? R.money(r.total) : '—'}</td><td>${STATUS[r.status]}</td></tr>`).join('') || '<tr><td colspan="7" class="empty">لا فواتير شراء</td></tr>'}</table></div>`;
    v.onclick = e => { const tr = e.target.closest('[data-href]'); if (tr) location.hash = tr.dataset.href; };
    $('#newP').onclick = async () => {
      const sups = await R.q(sb.from('suppliers').select('id,name').eq('is_active', true).order('name'));
      if (!sups.length) { R.toast('أضف مورداً أولاً من صفحة الموردين', 'warn'); return R.go('suppliers'); }
      const a = await R.ask('فاتورة شراء جديدة', `<label>المورد<select name="supplier_id" required>${R.opts(sups)}</select></label><label>رقم فاتورة المورد<input name="no" dir="ltr"></label>
        <label>التاريخ<input name="d" type="date" value="${R.today()}"></label><label>الدفع<select name="pt"><option value="credit">آجل</option><option value="cash">نقدي</option></select></label>
        <label>العملة<select name="cur"><option>IQD</option><option>USD</option></select></label><label>سعر الدولار<input name="rate" type="number" step="any" value="${R.st?.usd_rate || ''}"></label>`, 'إنشاء');
      if (!a) return;
      R.busy(null, async () => {
        const [p] = await R.q(sb.from('purchases').insert({ supplier_id: a.supplier_id, supplier_invoice_no: a.no, invoice_date: a.d, payment_type: a.pt, currency: a.cur, usd_rate: a.cur === 'USD' ? +a.rate : null }).select());
        R.go('purchases/' + p.id);
      });
    };
  };

  const purchaseDoc = async (v, id, alive) => {
    const [p, items, whs] = await Promise.all([
      R.q(sb.from('purchases').select('*,suppliers(name)').eq('id', id).single()),
      R.q(sb.from('purchase_items').select('*,products(trade_name,strength,base_unit,product_units(id,name,factor,price))').eq('purchase_id', id).order('created_at')),
      R.list('warehouses'),
    ]);
    if (!alive()) return;
    const draft = p.status === 'draft';
    const rows = items.map(i => {
      const us = i.products.product_units.sort((a, b) => a.factor - b.factor);
      return draft ? `<div class="pl" data-it="${i.id}"><label>الصنف<b>${esc(R.pname(i.products))}</b></label>
        <label>الوحدة<select data-f="unit_id">${us.map(u => `<option value="${u.id}" ${u.id === i.unit_id ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select></label>
        <label>الكمية<input data-f="qty" type="number" min="0" value="${i.qty}"></label><label>بونص<input data-f="bonus" type="number" min="0" value="${i.bonus}"></label>
        <label>سعر الشراء<input data-f="unit_price" type="number" min="0" step="any" value="${i.unit_price}"></label>
        <label>الوجبة<input data-f="batch_no" value="${esc(i.batch_no)}" dir="ltr" required></label>
        <label>الانتهاء<input data-f="expiry" type="date" value="${i.expiry}"></label>
        <button class="btn d" data-del="${i.id}" title="حذف" style="align-self:end">×</button>
        <label>سعر بيع جديد للوحدة<input data-f="new_price" type="number" min="0" step="any" value="${i.new_price ?? ''}" placeholder="${R.n(us.find(u => u.id === i.unit_id)?.price)}"></label>
        <label>المخزن<select data-f="warehouse_id">${R.opts(whs, i.warehouse_id, w => w.name, 'مخزن البيع')}</select></label>
        <label class="chk"><input type="checkbox" data-f="is_consignment" ${i.is_consignment ? 'checked' : ''}> أمانة</label></div>`
        : `<tr><td>${esc(R.pname(i.products))}</td><td class="n">${i.qty}${i.bonus ? ' + ' + i.bonus : ''} ${esc(us.find(u => u.id === i.unit_id)?.name)}</td><td class="n">${R.n(i.unit_price)}</td><td class="ltr">${esc(i.batch_no)}</td><td>${R.d(i.expiry)}</td><td class="n">${R.n(i.qty * i.unit_price)}</td>
          ${R.can('purchase_return') ? `<td><input type="number" min="0" data-ret="${i.id}" value="0" style="width:80px" title="كمية الإرجاع بالوحدة الصغرى"></td>` : ''}</tr>`;
    });
    const gross = items.reduce((t, i) => t + i.qty * i.unit_price, 0);
    v.innerHTML = `<div class="top"><div><h1>فاتورة شراء ${esc(p.number || '(مسودة)')}</h1><div class="sub">${esc(p.suppliers?.name)} · ${R.d(p.invoice_date)} · ${p.payment_type === 'cash' ? 'نقدي' : 'آجل'} · ${p.currency}${p.supplier_invoice_no ? ' · رقم المورد ' + esc(p.supplier_invoice_no) : ''}</div></div>
      <div class="actions">${STATUS[p.status]}${draft ? '<button class="btn d" id="delP">حذف المسودة</button>' : ''}<a class="btn" href="#/purchases">رجوع</a></div></div>
      ${draft ? `<div class="card"><div class="tot"><h2>الأصناف</h2><button class="btn p" id="addI">+ صنف (بحث أو باركود)</button></div><div id="plBox">${rows.join('') || '<div class="empty">أضف الأصناف. مسح الرمز المربع يملأ الوجبة والانتهاء تلقائياً.</div>'}</div>
        <div class="form"><label>خصم على الفاتورة (${p.currency})<input id="pDisc" type="number" min="0" step="any" value="${p.discount}"></label><label>ملاحظات<input id="pNotes" value="${esc(p.notes)}"></label></div>
        <div class="tot"><span>المجموع قبل الخصم</span><b>${R.n(gross)} ${p.currency}</b></div>
        <div class="actions"><button class="btn p" id="postP" ${items.length ? '' : 'disabled'}>اعتماد الفاتورة وإدخال المخزون</button><span class="note">بعد الاعتماد لا تُعدّل؛ تُصحح بمرتجع.</span></div></div>`
      : `<div class="tbl"><table><tr><th>الصنف</th><th class="n">الكمية</th><th class="n">السعر</th><th>الوجبة</th><th>الانتهاء</th><th class="n">القيمة</th>${R.can('purchase_return') ? '<th>إرجاع</th>' : ''}</tr>${rows.join('')}</table></div>
        <div class="card"><dl class="kv"><dt>المجموع</dt><dd>${R.money(p.subtotal)}</dd><dt>الخصم</dt><dd>${R.n(p.discount)} ${p.currency}</dd><dt>الصافي (بالدينار)</dt><dd><b>${R.money(p.total)}</b></dd>${+p.consignment_value ? `<dt>بضاعة أمانة</dt><dd>${R.money(p.consignment_value)}</dd>` : ''}</dl>
        ${R.can('purchase_return') && p.status === 'posted' ? '<div class="actions"><input id="retReason" placeholder="سبب الإرجاع"><button class="btn" id="retP">إرجاع الكميات المحددة للمورد</button></div>' : ''}</div>`}`;

    if (!draft) {
      $('#retP') && ($('#retP').onclick = e => {
        const its = $$('[data-ret]').map(x => ({ item_id: x.dataset.ret, qty: +x.value })).filter(x => x.qty > 0);
        if (!its.length) return R.toast('حدد كمية الإرجاع', 'warn');
        R.busy(e.currentTarget, async () => { const r = await R.rpc('purchase_return', { pid: id, items: its, reason: $('#retReason').value }); R.toast(`سُجل مرتجع الشراء ${r.number}`); R.render(); });
      });
      return;
    }
    const save = async (row, f, val) => R.q(sb.from('purchase_items').update({ [f]: val }).eq('id', row)).catch(R.err);
    $('#plBox').onchange = e => {
      const el = e.target, f = el.dataset.f; if (!f) return;
      const val = el.type === 'checkbox' ? el.checked : el.type === 'number' ? (el.value === '' ? null : +el.value) : (el.value || (f === 'warehouse_id' ? null : ''));
      save(el.closest('[data-it]').dataset.it, f, val);
    };
    $('#plBox').onclick = async e => { const d = e.target.dataset.del; if (d) { await R.q(sb.from('purchase_items').delete().eq('id', d)).catch(R.err); R.render(); } };
    $('#pDisc').onchange = e => R.q(sb.from('purchases').update({ discount: +e.target.value || 0 }).eq('id', id)).catch(R.err);
    $('#pNotes').onchange = e => R.q(sb.from('purchases').update({ notes: e.target.value }).eq('id', id)).catch(R.err);
    $('#addI').onclick = async () => {
      const pr = await R.pickProduct(); if (!pr) return;
      const big = pr.product_units[pr.product_units.length - 1];
      R.busy(null, async () => {
        await R.q(sb.from('purchase_items').insert({ purchase_id: id, product_id: pr.id, unit_id: (pr._scan?.unit_id) || big.id, qty: 1,
          batch_no: pr._scan?.batch || '', expiry: pr._scan?.expiry || R.addDays(R.today(), 730) }));
        R.render();
      });
    };
    $('#delP').onclick = async () => { if (await R.confirm('حذف المسودة؟', 'حذف', true)) R.busy(null, async () => { await R.q(sb.from('purchases').delete().eq('id', id)); R.go('purchases'); }); };
    $('#postP').onclick = e => R.busy(e.currentTarget, async () => {
      await new Promise(r => setTimeout(r, 300));
      const r = await R.rpc('post_purchase', { pid: id });
      R.toast(`اعتُمدت ${r.number}: ${R.money(r.total)}`); R.render(); R.updatePill();
    });
  };

  /* ================= stock ================= */
  const VK = { opening: 'رصيد افتتاحي', sample_in: 'عينات واردة', adjust_in: 'تسوية بالزيادة', damage: 'إتلاف', donation: 'تبرع', gift: 'هدية', adjust_out: 'تسوية بالنقص' };
  const tabs = cur => `<div class="tabs">${[['', 'المخازن والمواقع'], ['vouchers', 'الأذونات'], ['transfers', 'التحويلات'], ['counts', 'الجرد']].map(([k, l]) => `<a href="#/stock${k ? '/' + k : ''}" class="${cur === k ? 'on' : ''}">${l}</a>`).join('')}</div>`;

  R.views.stock = async (v, [sec, id], alive) => {
    if (sec === 'vouchers') return id ? voucherDoc(v, id, alive) : listDocs(v, 'vouchers', alive);
    if (sec === 'transfers') return id ? transferDoc(v, id, alive) : listDocs(v, 'transfers', alive);
    if (sec === 'counts') return id ? countDoc(v, id, alive) : listDocs(v, 'counts', alive);
    R.forget('warehouses');
    const [whs, locs] = await Promise.all([R.list('warehouses'), R.q(sb.from('locations').select('*').order('name'))]);
    const val = R.can('view_cost') ? await R.q(sb.from('v_batch_stock').select('warehouse_id,qty,unit_cost').gt('qty', 0)) : [];
    if (!alive()) return;
    v.innerHTML = `<div class="top"><h1>المخزون</h1><div class="actions"><button class="btn" id="addW">+ مخزن</button></div></div>${tabs('')}
      <div class="grid3">${whs.map(w => { const vv = val.filter(x => x.warehouse_id === w.id); return `<div class="card"><div class="tot"><h2>${esc(w.name)}</h2>${w.is_sales_point ? '<span class="tag t-ok">نقطة البيع</span>' : ''}</div>
        ${R.can('view_cost') ? `<div class="small">قيمة المخزون بالكلفة: <b>${R.money(vv.reduce((t, x) => t + x.qty * x.unit_cost, 0))}</b></div>` : ''}
        <div class="small">المواقع: ${locs.filter(l => l.warehouse_id === w.id).map(l => `<span class="tag t-yel">${esc(l.name)}</span>`).join(' ') || '—'}</div>
        <div class="actions"><button class="btn" data-loc="${w.id}">+ موقع / رف</button>${!w.is_sales_point ? `<button class="btn" data-sp="${w.id}">اجعله نقطة البيع</button>` : ''}</div></div>`; }).join('')}</div>`;
    $('#addW').onclick = async () => { const a = await R.ask('مخزن جديد', '<label>الاسم<input name="name" required></label>'); if (a) R.busy(null, async () => { await R.q(sb.from('warehouses').insert({ name: a.name })); R.render(); }); };
    v.onclick = async e => {
      const t = e.target;
      if (t.dataset.loc) { const a = await R.ask('موقع جديد', '<label>اسم الرف أو الموقع<input name="name" required></label>'); if (a) R.busy(null, async () => { await R.q(sb.from('locations').insert({ warehouse_id: t.dataset.loc, name: a.name })); R.render(); }); }
      if (t.dataset.sp && await R.confirm('جعل هذا المخزن هو نقطة البيع؟')) R.busy(null, async () => {
        await R.q(sb.from('warehouses').update({ is_sales_point: false }).neq('id', t.dataset.sp));
        await R.q(sb.from('warehouses').update({ is_sales_point: true }).eq('id', t.dataset.sp));
        await R.q(sb.from('settings').update({ sales_warehouse_id: t.dataset.sp }).eq('id', 1)).catch(() => {});
        R.forget('warehouses'); R.render();
      });
    };
  };

  const listDocs = async (v, kind, alive) => {
    const whs = await R.list('warehouses'); const wn = w => whs.find(x => x.id === w)?.name || '';
    const rows = await R.q(sb.from(kind).select('*').order('created_at', { ascending: false }).limit(150));
    if (!alive()) return;
    const title = { vouchers: 'أذونات الإدخال والإخراج', transfers: 'التحويلات بين المخازن', counts: 'الجرد' }[kind];
    const desc = r => kind === 'vouchers' ? `${VK[r.kind]} · ${wn(r.warehouse_id)}${r.party ? ' · ' + esc(r.party) : ''}` : kind === 'transfers' ? `${wn(r.from_wh)} ← ${wn(r.to_wh)}` : `${wn(r.warehouse_id)} · ${esc(r.scope)}`;
    v.innerHTML = `<div class="top"><h1>${title}</h1><div class="actions"><button class="btn p" id="newD">+ جديد</button></div></div>${tabs(kind)}
      <div class="tbl"><table><tr><th>الرقم</th><th>التاريخ</th><th>التفاصيل</th><th>الحالة</th></tr>${rows.map(r => `<tr class="click" data-href="#/stock/${kind}/${r.id}"><td class="ltr">${esc(r.number || '—')}</td><td>${R.dt(r.created_at)}</td><td>${desc(r)}</td><td>${STATUS[r.status]}</td></tr>`).join('') || '<tr><td colspan="4" class="empty">لا شيء بعد</td></tr>'}</table></div>`;
    v.onclick = e => { const tr = e.target.closest('[data-href]'); if (tr) location.hash = tr.dataset.href; };
    $('#newD').onclick = async () => {
      const W = R.opts(whs);
      if (kind === 'vouchers') {
        const a = await R.ask('إذن جديد', `<label>النوع<select name="kind">${Object.entries(VK).filter(([k]) => ['damage', 'donation', 'gift'].includes(k) ? R.can('write_off') : R.can('stock_ops')).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label>
          <label>المخزن<select name="wh">${W}</select></label><label>الجهة (اختياري)<input name="party"></label><label>السبب<input name="reason"></label>`, 'إنشاء');
        if (a) R.busy(null, async () => { const [d] = await R.q(sb.from('vouchers').insert({ kind: a.kind, warehouse_id: a.wh, party: a.party, reason: a.reason }).select()); R.go('stock/vouchers/' + d.id); });
      } else if (kind === 'transfers') {
        const a = await R.ask('تحويل جديد', `<label>من<select name="f">${W}</select></label><label>إلى<select name="t">${W}</select></label><label>ملاحظات<input name="notes"></label>`, 'إنشاء');
        if (a) R.busy(null, async () => { const [d] = await R.q(sb.from('transfers').insert({ from_wh: a.f, to_wh: a.t, notes: a.notes }).select()); R.go('stock/transfers/' + d.id); });
      } else {
        const locs = await R.q(sb.from('locations').select('id,name,warehouse_id').order('name'));
        const a = await R.ask('جرد جديد', `<label>المخزن<select name="wh">${W}</select></label><label>موقع محدد (اختياري)<select name="loc"><option value="">كل المخزن</option>${locs.map(l => `<option value="${l.id}">${esc(wn(l.warehouse_id))} / ${esc(l.name)}</option>`).join('')}</select></label>
          <label>طريقة البدء<select name="mode"><option value="fill">الكميات مملوءة بالرصيد الحالي (عدّل المختلف فقط)</option><option value="empty">فارغ — أعدّ كل شيء</option></select></label>`, 'بدء الجرد');
        if (a) R.busy(null, async () => { const c = await R.rpc('start_count', { wh: a.wh, loc: a.loc || null, mode: a.mode }); R.go('stock/counts/' + c); });
      }
    };
  };

  const batchPick = async (pr, wh) => {
    const bs = await R.q(sb.from('v_batch_stock').select('*').eq('product_id', pr.id).eq('warehouse_id', wh).gt('qty', 0).order('expiry'));
    if (!bs.length) { R.toast('لا رصيد لهذا الصنف في المخزن', 'warn'); return null; }
    const a = await R.ask(R.pname(pr), `<label class="full">الوجبة<select name="b">${bs.map(b => `<option value="${b.batch_id}" ${b.batch_id === pr._scan?.batch_id ? 'selected' : ''}>${esc(b.batch_no)} · ينتهي ${R.d(b.expiry)} · المتوفر ${b.qty} ${esc(pr.base_unit)}</option>`).join('')}</select></label>
      <label>الكمية<input name="q" type="number" min="1" value="1" required></label><label>الوحدة<select name="u">${pr.product_units.map(u => `<option value="${u.id}">${esc(u.name)}</option>`).join('')}</select></label>`, 'إضافة');
    if (!a) return null;
    return { batch_id: a.b, qty: +a.q, unit: pr.product_units.find(u => u.id === a.u) };
  };

  const voucherDoc = async (v, id, alive) => {
    const [d, items] = await Promise.all([R.q(sb.from('vouchers').select('*,warehouses(name)').eq('id', id).single()),
      R.q(sb.from('voucher_items').select('*,products(trade_name,strength,base_unit),product_units(name),batches(batch_no,expiry)').eq('voucher_id', id))]);
    if (!alive()) return;
    const incoming = ['opening', 'sample_in', 'adjust_in'].includes(d.kind), draft = d.status === 'draft';
    v.innerHTML = `<div class="top"><div><h1>${VK[d.kind]} ${esc(d.number || '')}</h1><div class="sub">${esc(d.warehouses?.name)}${d.party ? ' · ' + esc(d.party) : ''}${d.reason ? ' · ' + esc(d.reason) : ''}</div></div>
      <div class="actions">${STATUS[d.status]}${draft ? '<button class="btn p" id="addI">+ صنف</button>' : ''}<a class="btn" href="#/stock/vouchers">رجوع</a></div></div>
      <div class="tbl"><table><tr><th>الصنف</th><th class="n">الكمية</th><th>الوجبة</th><th>الانتهاء</th>${incoming && R.can('view_cost') ? '<th class="n">الكلفة</th>' : ''}<th></th></tr>
      ${items.map(i => `<tr><td>${esc(R.pname(i.products))}</td><td class="n">${i.qty} ${esc(i.product_units?.name)}</td><td class="ltr">${esc(i.batches?.batch_no || i.batch_no)}</td><td>${R.d(i.batches?.expiry || i.expiry)}</td>${incoming && R.can('view_cost') ? `<td class="n">${R.n(i.unit_cost)}</td>` : ''}
        <td>${draft ? `<button class="btn d" data-del="${i.id}">×</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="6" class="empty">لا أصناف</td></tr>'}</table></div>
      ${draft ? `<div class="actions"><button class="btn p" id="postD" ${items.length ? '' : 'disabled'}>اعتماد الإذن</button><button class="btn d" id="delD">حذف المسودة</button></div>` : ''}`;
    if (!draft) return;
    $('#addI').onclick = async () => {
      const pr = await R.pickProduct(); if (!pr) return;
      if (incoming) {
        const a = await R.ask(R.pname(pr), `<label>الكمية<input name="q" type="number" min="1" required value="1"></label><label>الوحدة<select name="u">${pr.product_units.map(u => `<option value="${u.id}">${esc(u.name)}</option>`).join('')}</select></label>
          <label>رقم الوجبة<input name="b" required dir="ltr" value="${esc(pr._scan?.batch || '')}"></label><label>تاريخ الانتهاء<input name="e" type="date" required value="${pr._scan?.expiry || ''}"></label>
          <label>كلفة الوحدة المختارة (د.ع)<input name="c" type="number" min="0" step="any" value="0"></label>`, 'إضافة');
        if (a) R.busy(null, async () => { await R.q(sb.from('voucher_items').insert({ voucher_id: id, product_id: pr.id, unit_id: a.u, qty: +a.q, batch_no: a.b.trim(), expiry: a.e, unit_cost: +a.c || 0 })); R.render(); });
      } else {
        const b = await batchPick(pr, d.warehouse_id);
        if (b) R.busy(null, async () => { await R.q(sb.from('voucher_items').insert({ voucher_id: id, product_id: pr.id, unit_id: b.unit.id, qty: b.qty, batch_id: b.batch_id })); R.render(); });
      }
    };
    v.onclick = async e => { const x = e.target.dataset.del; if (x) R.busy(null, async () => { await R.q(sb.from('voucher_items').delete().eq('id', x)); R.render(); }); };
    $('#postD').onclick = e => R.busy(e.currentTarget, async () => { const r = await R.rpc('post_voucher', { vid: id }); R.toast('اعتُمد الإذن ' + r.number); R.render(); });
    $('#delD').onclick = async () => { if (await R.confirm('حذف المسودة؟', 'حذف', true)) R.busy(null, async () => { await R.q(sb.from('vouchers').delete().eq('id', id)); R.go('stock/vouchers'); }); };
  };

  const transferDoc = async (v, id, alive) => {
    const whs = await R.list('warehouses'); const wn = w => whs.find(x => x.id === w)?.name || '';
    const [d, items] = await Promise.all([R.q(sb.from('transfers').select('*').eq('id', id).single()),
      R.q(sb.from('transfer_items').select('*,batches(batch_no,expiry,products(trade_name,strength,base_unit))').eq('transfer_id', id))]);
    if (!alive()) return;
    const draft = d.status === 'draft';
    v.innerHTML = `<div class="top"><div><h1>تحويل ${esc(d.number || '')}</h1><div class="sub">من ${esc(wn(d.from_wh))} إلى ${esc(wn(d.to_wh))}</div></div>
      <div class="actions">${STATUS[d.status]}${draft ? '<button class="btn p" id="addI">+ صنف</button>' : ''}<a class="btn" href="#/stock/transfers">رجوع</a></div></div>
      <div class="tbl"><table><tr><th>الصنف</th><th>الوجبة</th><th>الانتهاء</th><th class="n">الكمية</th><th></th></tr>
      ${items.map(i => `<tr><td>${esc(R.pname(i.batches.products))}</td><td class="ltr">${esc(i.batches.batch_no)}</td><td>${R.d(i.batches.expiry)}</td><td class="n">${i.base_qty} ${esc(i.batches.products.base_unit)}</td><td>${draft ? `<button class="btn d" data-del="${i.id}">×</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">لا أصناف</td></tr>'}</table></div>
      ${draft ? `<div class="actions"><button class="btn p" id="postD" ${items.length ? '' : 'disabled'}>اعتماد التحويل</button><button class="btn d" id="delD">حذف المسودة</button></div>` : ''}`;
    if (!draft) return;
    $('#addI').onclick = async () => {
      const pr = await R.pickProduct(); if (!pr) return; const b = await batchPick(pr, d.from_wh);
      if (b) R.busy(null, async () => { await R.q(sb.from('transfer_items').insert({ transfer_id: id, batch_id: b.batch_id, base_qty: b.qty * b.unit.factor })); R.render(); });
    };
    v.onclick = async e => { const x = e.target.dataset.del; if (x) R.busy(null, async () => { await R.q(sb.from('transfer_items').delete().eq('id', x)); R.render(); }); };
    $('#postD').onclick = e => R.busy(e.currentTarget, async () => { const r = await R.rpc('post_transfer', { tid: id }); R.toast('اعتُمد التحويل ' + r.number); R.render(); });
    $('#delD').onclick = async () => { if (await R.confirm('حذف المسودة؟', 'حذف', true)) R.busy(null, async () => { await R.q(sb.from('transfers').delete().eq('id', id)); R.go('stock/transfers'); }); };
  };

  const countDoc = async (v, id, alive) => {
    const [c, items] = await Promise.all([R.q(sb.from('counts').select('*,warehouses(name)').eq('id', id).single()),
      R.q(sb.from('count_items').select('*,batches(batch_no,expiry,unit_cost,products(trade_name,strength,base_unit))').eq('count_id', id))]);
    if (!alive()) return;
    items.sort((a, b) => R.pname(a.batches.products).localeCompare(R.pname(b.batches.products)));
    const draft = c.status === 'draft';
    const diff = items.filter(i => i.counted_qty !== i.system_qty);
    v.innerHTML = `<div class="top"><div><h1>جرد ${esc(c.warehouses?.name)} — ${esc(c.scope)}</h1><div class="sub">${R.dt(c.created_at)} · ${items.length} وجبة · ${diff.length} فرق</div></div>
      <div class="actions">${STATUS[c.status]}${draft ? '<button class="btn" id="addI">+ صنف</button>' : ''}<a class="btn" href="#/stock/counts">رجوع</a></div></div>
      ${draft ? '<p class="note">اكتب الكمية المعدودة فعلاً بالوحدة الصغرى. تُحفظ كل خانة فوراً. عند الاعتماد تُسجل الفروقات مقابل الرصيد في تلك اللحظة.</p>' : ''}
      <div class="tbl"><table><tr><th>الصنف</th><th>الوجبة</th><th>الانتهاء</th><th class="n">النظام</th><th class="n">المعدود</th><th class="n">الفرق</th></tr>
      ${items.map(i => { const df = i.counted_qty - i.system_qty; return `<tr class="${df ? 'hl' : ''}"><td>${esc(R.pname(i.batches.products))}</td><td class="ltr">${esc(i.batches.batch_no)}</td><td>${R.d(i.batches.expiry)}</td><td class="n">${i.system_qty}</td>
        <td class="n">${draft ? `<input type="number" min="0" data-ci="${i.id}" value="${i.counted_qty}" style="width:90px">` : i.counted_qty}</td><td class="n ${df < 0 ? 'neg' : df ? 'pos-ok' : ''}">${df ? (df > 0 ? '+' : '') + df : '—'}</td></tr>`; }).join('') || '<tr><td colspan="6" class="empty">لا وجبات</td></tr>'}</table></div>
      ${draft ? '<div class="actions"><button class="btn p" id="postC">اعتماد الجرد وتسوية الفروقات</button><button class="btn d" id="delC">حذف</button></div>' : ''}`;
    if (!draft) return;
    v.onchange = e => { const x = e.target.dataset.ci; if (x) R.q(sb.from('count_items').update({ counted_qty: Math.max(0, +e.target.value || 0) }).eq('id', x)).then(() => e.target.closest('tr').classList.add('hl')).catch(R.err); };
    $('#addI').onclick = async () => { const pr = await R.pickProduct(); if (!pr) return; R.busy(null, async () => { const n = await R.rpc('count_add_product', { c: id, prod: pr.id }); R.toast(n ? `أُضيفت ${n} وجبة` : 'موجودة في الجرد'); R.render(); }); };
    $('#postC').onclick = e => R.busy(e.currentTarget, async () => {
      if (!await R.confirm(`اعتماد الجرد؟ ${diff.length} فرق ستُسجل.`)) return;
      const r = await R.rpc('post_count', { c: id }); R.toast(`اعتُمد: ${r.differences} فرق${R.can('view_cost') ? ' بقيمة ' + R.money(r.value) : ''}`); R.render(); R.updatePill();
    });
    $('#delC').onclick = async () => { if (await R.confirm('حذف الجرد؟', 'حذف', true)) R.busy(null, async () => { await R.q(sb.from('counts').delete().eq('id', id)); R.go('stock/counts'); }); };
  };
})();
