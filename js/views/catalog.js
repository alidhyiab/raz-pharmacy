/* RAZ web — products (units, barcodes, batches, movements) and the drug guide */
(() => {
  const R = window.RAZ, { sb, esc, $, $$ } = R;
  const like = q => `%${q.trim().replace(/[%_,()]/g, ' ').replace(/[iy]/gi, '_')}%`;  // i/y: Amoxicillin = Amoxycillin
  const FORMS = ['أقراص', 'كبسول', 'شراب', 'معلق', 'حقن', 'قطرة', 'مرهم', 'كريم', 'جل', 'تحاميل', 'بخاخ', 'مسحوق أو أكياس', 'محلول', 'لصقة', 'أخرى'];
  const CATS = ['أدوية', 'مستلزمات طبية', 'تجميل وعناية', 'حليب وأغذية أطفال', 'مكملات وفيتامينات', 'أخرى'];

  /* ================= products list ================= */
  R.views.products = async (v, [id], alive) => {
    if (id === 'new') { const pf = R._prefill; R._prefill = null; return productForm(v, null, pf); }
    if (id) return productDetail(v, id, alive);
    const p = new URLSearchParams(location.hash.split('?')[1] || '');
    const qs = p.get('q') || '', cat = p.get('cat') || '', flt = p.get('f') || '';
    let q = sb.from('products').select('id,trade_name,strength,generic_name,dosage_form,category,base_unit,min_stock,rx,is_active,product_units(name,factor,price,is_default)').order('trade_name').limit(300);
    if (qs) q = q.or(`trade_name.ilike.${like(qs)},generic_name.ilike.${like(qs)}`);
    if (cat) q = q.eq('category', cat);
    if (flt !== 'inactive') q = q.eq('is_active', true); else q = q.eq('is_active', false);
    let rows = await R.q(q);
    const st = rows.length ? await R.q(sb.from('v_product_stock').select('*').in('product_id', rows.map(r => r.id))) : [];
    rows = rows.map(r => ({ ...r, s: st.find(x => x.product_id === r.id) || { qty: 0, sellable: 0 } }));
    if (flt === 'out') rows = rows.filter(r => r.s.qty <= 0);
    if (flt === 'low') rows = rows.filter(r => r.min_stock > 0 && r.s.qty < r.min_stock);
    if (!alive()) return;
    v.innerHTML = `<div class="top"><div><h1>الأصناف</h1><div class="sub">${rows.length} صنف${rows.length === 300 ? ' (أول 300 — ضيّق البحث)' : ''}</div></div>
      <div class="actions">${R.can('manage_products') ? '<a class="btn p" href="#/products/new">+ صنف جديد</a><a class="btn" href="#/guide">إضافة من الدليل</a>' : ''}</div></div>
      <form class="toolbar" id="pf"><label class="grow">بحث<input type="search" name="q" value="${esc(qs)}" placeholder="الاسم التجاري أو العلمي أو امسح باركود" id="pq"></label>
        <button class="btn" type="button" data-cam="#pq">${R.icon('camera','s')}</button>
        <label>الفئة<select name="cat"><option value="">الكل</option>${CATS.map(c => `<option ${c === cat ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
        <label>عرض<select name="f"><option value="">الفعّالة</option><option value="out" ${flt === 'out' ? 'selected' : ''}>نافد</option><option value="low" ${flt === 'low' ? 'selected' : ''}>تحت الحد</option><option value="inactive" ${flt === 'inactive' ? 'selected' : ''}>موقوفة</option></select></label>
        <button class="btn">بحث</button></form>
      <div class="tbl"><table><tr><th>الصنف</th><th class="hide-s">العلمي</th><th class="hide-s">الشكل</th><th class="n">الرصيد</th><th class="n">سعر البيع</th><th>أقرب انتهاء</th></tr>
      ${rows.map(r => { const u = r.product_units.find(x => x.is_default) || r.product_units[0]; return `<tr class="click" data-href="#/products/${r.id}">
        <td><b>${esc(R.pname(r))}</b>${r.rx ? ' <span class="tag t-warn">وصفة</span>' : ''}</td><td class="hide-s small">${esc(r.generic_name)}</td><td class="hide-s">${esc(r.dosage_form)}</td>
        <td class="n ${r.s.qty <= 0 ? 'neg' : r.min_stock && r.s.qty < r.min_stock ? 'neg' : ''}">${R.n(r.s.qty)} ${esc(r.base_unit)}</td>
        <td class="n">${u ? R.money(u.price) + ' / ' + esc(u.name) : '—'}</td><td>${r.s.nearest ? R.expTag(r.s.nearest) : '—'}</td></tr>`; }).join('') || '<tr><td colspan="6" class="empty">لا أصناف. أضف أول صنف أو استورد من الدليل.</td></tr>'}</table></div>`;
    $('#pf').onsubmit = async e => {
      e.preventDefault(); const fd = new FormData(e.target); const raw = fd.get('q').trim();
      if (raw && isCode(raw)) { const f = await R.scanToProduct(raw).catch(R.err); if (f?.product_id) R.go('products/' + f.product_id); return; }
      location.hash = '#/products?' + new URLSearchParams(fd);
    };
    v.onclick = e => { const tr = e.target.closest('[data-href]'); if (tr) location.hash = tr.dataset.href; };
  };

  /* ================= product form ================= */
  const productForm = async (v, p, fromRef) => {
    const locs = await R.q(sb.from('locations').select('id,name,warehouses(name)').order('name'));
    const x = p || fromRef || {};
    v.innerHTML = `<div class="top"><h1>${p ? 'تعديل صنف' : 'صنف جديد'}</h1><a class="btn" href="${p ? '#/products/' + p.id : '#/products'}">رجوع</a></div>
      <form class="card form" id="prf">
        <label>الاسم التجاري *<input name="trade_name" required value="${esc(x.trade_name)}"></label>
        <label>التركيز<input name="strength" value="${esc(x.strength)}" dir="ltr"></label>
        <label>الاسم العلمي<input name="generic_name" value="${esc(x.generic_name)}" dir="ltr"></label>
        <label>الشكل الدوائي<input name="dosage_form" list="forms" value="${esc(x.dosage_form)}"></label>
        <label>الفئة<select name="category">${CATS.map(c => `<option ${c === (x.category || 'أدوية') ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
        <label>الشركة المصنعة<input name="manufacturer" value="${esc(x.manufacturer || x.company)}"></label>
        <label>الوحدة الصغرى *<input name="base_unit" required value="${esc(x.base_unit || 'حبة')}" list="bunits"></label>
        <label>الحد الأدنى (بالوحدة الصغرى)<input name="min_stock" type="number" min="0" value="${x.min_stock || 0}"></label>
        <label>كمية إعادة الطلب<input name="reorder_qty" type="number" min="0" value="${x.reorder_qty || 0}"></label>
        <label>الموقع في الرفوف<select name="location_id">${R.opts(locs, x.location_id, l => `${l.warehouses?.name} / ${l.name}`, '—')}</select></label>
        <label class="chk"><input type="checkbox" name="rx" ${x.rx ? 'checked' : ''}> يحتاج وصفة طبية</label>
        ${p ? `<label class="chk"><input type="checkbox" name="is_active" ${p.is_active ? 'checked' : ''}> فعّال</label>` : ''}
        <label class="full">ملاحظات<textarea name="notes">${esc(x.notes)}</textarea></label>
        ${!p ? `<fieldset class="full card" style="gap:8px"><b>وحدات البيع</b><p class="note">الوحدة الصغرى معاملها 1. أضف العلبة/الشريط بعدد ما فيها من الوحدة الصغرى.</p>
          <div class="form"><label>وحدة 1<input name="u1" value="${esc(x.base_unit || 'حبة')}" readonly></label><label>سعرها<input name="p1" type="number" min="0" step="any" value="0"></label>
          <label>وحدة 2 (اختياري)<input name="u2" placeholder="شريط" value="${esc(fromRef?._u2 || '')}"></label><label>كم وحدة صغرى فيها<input name="f2" type="number" min="2" value="${fromRef?._f2 || ''}"></label><label>سعرها<input name="p2" type="number" min="0" step="any"></label>
          <label>وحدة 3 (اختياري)<input name="u3" placeholder="علبة" value="${fromRef ? (fromRef._u3 ?? 'علبة') : ''}"></label><label>كم وحدة صغرى فيها<input name="f3" type="number" min="2" value="${fromRef?._f3 || ''}"></label><label>سعرها<input name="p3" type="number" min="0" step="any" value="${fromRef?.kimadia_price || ''}"></label></div>
          <label>باركود العلبة (اختياري)<input name="barcode" dir="ltr" id="nbc" value="${esc(R.showCode(fromRef?._barcode || ''))}"></label><button class="btn" type="button" data-cam="#nbc" data-fill-only>${R.icon('camera','s')}مسح</button></fieldset>` : ''}
        <div class="actions full"><button class="btn p">حفظ</button></div></form>
      <datalist id="forms">${FORMS.map(f => `<option>${f}</option>`).join('')}</datalist><datalist id="bunits"><option>حبة</option><option>كبسولة</option><option>قنينة</option><option>أمبول</option><option>أنبوب</option><option>قطعة</option><option>كيس</option><option>علبة</option></datalist>`;
    const bu = $('#prf').base_unit; if ($('#prf').u1) bu.oninput = () => { $('#prf').u1.value = bu.value; };
    $('#prf').onsubmit = e => {
      e.preventDefault(); const f = e.target;
      const row = { trade_name: f.trade_name.value.trim(), strength: f.strength.value.trim(), generic_name: f.generic_name.value.trim(), dosage_form: f.dosage_form.value.trim(),
        category: f.category.value, manufacturer: f.manufacturer.value.trim(), base_unit: f.base_unit.value.trim(), min_stock: +f.min_stock.value || 0, reorder_qty: +f.reorder_qty.value || 0,
        location_id: f.location_id.value || null, rx: f.rx.checked, notes: f.notes.value };
      R.busy(e.submitter, async () => {
        if (p) { row.is_active = f.is_active.checked; await R.q(sb.from('products').update(row).eq('id', p.id)); if (row.base_unit !== p.base_unit) await R.q(sb.from('product_units').update({ name: row.base_unit }).eq('product_id', p.id).eq('factor', 1)); R.toast('حُفظ الصنف'); return R.go('products/' + p.id); }
        if (fromRef?.id) row.reference_id = fromRef.id;
        const [np] = await R.q(sb.from('products').insert(row).select());
        const units = [{ product_id: np.id, name: row.base_unit, factor: 1, price: +f.p1.value || 0, is_default: !f.u2.value && !f.u3.value }];
        if (f.u2.value && +f.f2.value > 1) units.push({ product_id: np.id, name: f.u2.value.trim(), factor: +f.f2.value, price: +f.p2.value || 0, is_default: !f.u3.value });
        if (f.u3.value && +f.f3.value > 1) units.push({ product_id: np.id, name: f.u3.value.trim(), factor: +f.f3.value, price: +f.p3.value || 0, is_default: true });
        if (!units.some(u => u.is_default)) units[units.length - 1].is_default = true;
        const us = await R.q(sb.from('product_units').insert(units).select());
        if (f.barcode.value.trim()) {
          const c = R.parseCode(f.barcode.value);
          await R.q(sb.from('product_barcodes').insert({ barcode: c.key, product_id: np.id, unit_id: us.sort((a, b) => b.factor - a.factor)[0].id })).catch(R.err);
        }
        R.toast('أُضيف الصنف'); R.go('products/' + np.id);
      });
    };
  };

  /* ================= product detail ================= */
  const productDetail = async (v, id, alive) => {
    if (id && location.hash.endsWith('/edit')) { const p = await R.q(sb.from('products').select('*').eq('id', id).single()); return productForm(v, p); }
    const [p, units, codes, stock, whs, mv] = await Promise.all([
      R.q(sb.from('products').select('*,locations(name)').eq('id', id).single()),
      R.q(sb.from('product_units').select('*').eq('product_id', id).order('factor')),
      R.q(sb.from('product_barcodes').select('barcode,unit_id').eq('product_id', id)),
      R.q(sb.from('v_batch_stock').select('*').eq('product_id', id).order('expiry')),
      R.list('warehouses'),
      R.q(sb.from('movements').select('at,qty,kind,note,warehouse_id,batches(batch_no)').eq('product_id', id).order('at', { ascending: false }).limit(60)),
    ]);
    if (!alive()) return;
    const total = stock.reduce((t, b) => t + b.qty, 0);
    const wn = w => whs.find(x => x.id === w)?.name || '';
    const M = R.can('manage_products');
    const KIND = { purchase: 'شراء', sale: 'بيع', sale_return: 'مرتجع بيع', purchase_return: 'مرتجع شراء', transfer_in: 'تحويل داخل', transfer_out: 'تحويل خارج', count: 'جرد', cancel: 'إلغاء بيع', opening: 'رصيد افتتاحي', damage: 'إتلاف', donation: 'تبرع', gift: 'هدية', sample_in: 'عينة', adjust_in: 'تسوية +', adjust_out: 'تسوية −' };
    v.innerHTML = `<div class="top"><div><h1>${esc(R.pname(p))}</h1><div class="sub">${esc(p.generic_name)} · ${esc(p.dosage_form)} · ${esc(p.category)}${p.is_active ? '' : ' · <span class="neg">موقوف</span>'}</div></div>
      <div class="actions">${M ? `<a class="btn" href="#/products/${id}/edit">تعديل</a>` : ''}${R.can('labels') ? `<a class="btn" href="#/labels?p=${id}">ملصقات</a>` : ''}<a class="btn" href="#/products">رجوع</a></div></div>
      <div class="grid4"><div class="card kpi"><span>الرصيد الكلي</span><b>${R.n(total)}</b><i>${esc(p.base_unit)}</i></div>
        <div class="card kpi"><span>الحد الأدنى</span><b>${R.n(p.min_stock)}</b></div><div class="card kpi"><span>الموقع</span><b style="font-size:18px">${esc(p.locations?.name || '—')}</b></div>
        <div class="card kpi"><span>يحتاج وصفة</span><b style="font-size:18px">${p.rx ? 'نعم' : 'لا'}</b></div></div>
      <div class="row"><div class="card" style="flex:1;min-width:300px"><div class="tot"><h2>وحدات البيع والأسعار</h2>${M ? '<button class="btn" id="addU">+ وحدة</button>' : ''}</div>
        <div class="tbl"><table><tr><th>الوحدة</th><th class="n">المعامل</th><th class="n">السعر</th><th></th></tr>${units.map(u => `<tr><td>${esc(u.name)}${u.is_default ? ' <span class="tag t-ok">افتراضية</span>' : ''}</td><td class="n">${u.factor}</td><td class="n">${R.money(u.price)}</td>
          <td><div class="actions" style="flex-wrap:nowrap;justify-content:flex-end">${M ? `<button class="iconbtn" data-eu="${u.id}" title="تعديل الوحدة" aria-label="تعديل الوحدة">${R.icon('pencil', 's')}</button>${u.factor !== 1 ? `<button class="iconbtn" data-du="${u.id}" title="حذف الوحدة" aria-label="حذف الوحدة" style="color:var(--crit)">${R.icon('trash-2', 's')}</button>` : ''}` : ''}</div></td></tr>`).join('')}</table></div>
          <p class="note" style="margin:0">الوحدة ذات المعامل 1 هي الوحدة الصغرى (${esc(p.base_unit)})، وكل الأرصدة تُحسب بها. المعامل لكل وحدة أخرى = كم ${esc(p.base_unit)} فيها.</p></div>
        <div class="card" style="flex:1;min-width:280px"><div class="tot"><h2>الباركودات</h2>${M ? '<button class="btn" id="addB">+ باركود</button>' : ''}</div>
          ${codes.map(c => `<div class="li"><span class="ltr">${esc(R.showCode(c.barcode))}</span><span class="small">${esc(units.find(u => u.id === c.unit_id)?.name || '')} ${M ? `<button class="btn d" data-db="${esc(c.barcode)}" style="min-height:28px;padding:0 8px">حذف</button>` : ''}</span></div>`).join('') || '<div class="small">لا باركود. اربط باركود العلبة لتسريع البيع.</div>'}</div></div>
      <h2>الوجبات (الدفعات) في المخازن</h2>
      <div class="tbl"><table><tr><th>الوجبة</th><th>الانتهاء</th><th>المخزن</th><th class="n">الكمية</th>${R.can('view_cost') ? '<th class="n">الكلفة/وحدة</th>' : ''}<th>الحالة</th><th></th></tr>
      ${stock.map(b => `<tr><td class="ltr">${esc(b.batch_no)}</td><td>${R.expTag(b.expiry)}</td><td>${esc(wn(b.warehouse_id))}</td><td class="n">${R.n(b.qty)}</td>${R.can('view_cost') ? `<td class="n">${R.n(b.unit_cost)}</td>` : ''}
        <td>${b.status === 'active' ? '<span class="tag t-ok">صالحة</span>' : b.status === 'quarantine' ? '<span class="tag t-warn">محجوزة</span>' : '<span class="tag t-crit">منتهية</span>'}${b.is_consignment ? ' <span class="tag t-yel">أمانة</span>' : ''}</td>
        <td>${M ? `<button class="btn" data-bs="${b.batch_id}" data-st="${b.status === 'active' ? 'quarantine' : 'active'}">${b.status === 'active' ? 'حجز' : 'إطلاق'}</button>` : ''}</td></tr>`).join('') || `<tr><td colspan="7" class="empty">لا رصيد. أدخله بفاتورة شراء أو إذن رصيد افتتاحي من صفحة المخزون.</td></tr>`}</table></div>
      <details><summary>آخر الحركات</summary><div class="tbl" style="margin-top:8px"><table><tr><th>الوقت</th><th>النوع</th><th>الوجبة</th><th>المخزن</th><th class="n">الكمية</th><th>ملاحظة</th></tr>
        ${mv.map(m => `<tr><td>${R.dt(m.at)}</td><td>${KIND[m.kind] || m.kind}</td><td class="ltr">${esc(m.batches?.batch_no)}</td><td>${esc(wn(m.warehouse_id))}</td><td class="n ${m.qty < 0 ? 'neg' : 'pos-ok'}">${m.qty > 0 ? '+' : ''}${m.qty}</td><td class="small">${esc(m.note)}</td></tr>`).join('') || '<tr><td colspan="6" class="empty">لا حركات</td></tr>'}</table></div></details>`;

    const unitDlg = async u => {
      const base = u?.factor === 1;
      const a = await R.ask(u ? (base ? 'تعديل الوحدة الصغرى' : 'تعديل وحدة') : 'وحدة جديدة', `<label>الاسم<input name="name" required value="${esc(u?.name)}" placeholder="شريط، علبة، باكيت…"></label>
        ${base ? `<div class="note full" style="margin:0">هذه الوحدة الصغرى للصنف: معاملها ثابت 1، وتغيير اسمها يغيّر الوحدة الصغرى للصنف كله.</div>`
          : `<label>كم ${esc(p.base_unit)} في هذه الوحدة<input name="factor" type="number" min="2" step="1" required value="${u?.factor || ''}"></label>`}
        <label>سعر البيع (د.ع)<input name="price" type="number" min="0" step="any" required value="${u?.price ?? ''}"></label><label class="chk"><input type="checkbox" name="is_default" ${u?.is_default ? 'checked' : ''}> الوحدة الافتراضية عند البيع</label>
        ${u && !base && total > 0 ? `<div class="msg warn full">${R.icon('triangle-alert')}<span>للصنف رصيد. تغيير المعامل يغيّر عدد الشرائط/العلب التي يُحسب بها هذا الرصيد.</span></div>` : ''}`);
      if (!a) return;
      R.busy(null, async () => {
        const row = { name: a.name.trim(), price: +a.price, is_default: a.is_default };
        if (!base) row.factor = Math.round(+a.factor);
        if (!base && units.some(x => x.id !== u?.id && x.factor === row.factor)) throw new Error('توجد وحدة أخرى بنفس العدد');
        if (row.is_default) await R.q(sb.from('product_units').update({ is_default: false }).eq('product_id', id));
        if (u) await R.q(sb.from('product_units').update(row).eq('id', u.id)); else await R.q(sb.from('product_units').insert({ ...row, product_id: id }));
        if (base && row.name !== p.base_unit) await R.q(sb.from('products').update({ base_unit: row.name }).eq('id', id));
        R.toast('حُفظت الوحدة'); R.render();
      });
    };
    $('#addU') && ($('#addU').onclick = () => unitDlg(null));
    $('#addB') && ($('#addB').onclick = () => {
      const sh = R.modal(`<h2>ربط باركود</h2><form class="stack" id="bf"><label>الباركود<input name="code" id="bcIn" required dir="ltr" autofocus></label><button class="btn" type="button" data-cam="#bcIn">${R.icon('camera','s')}مسح بالكاميرا</button>
        <label>الوحدة التي يمثلها<select name="unit">${units.map(u => `<option value="${u.id}" ${u.factor === Math.max(...units.map(x => x.factor)) ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select></label>
        <div class="actions"><button class="btn p">ربط</button><button class="btn" type="button" data-close-btn>إلغاء</button></div></form>`);
      sh.querySelector('#bf').onsubmit = e => {
        e.preventDefault(); const c = R.parseCode(e.target.code.value);
        const btn = e.target.querySelector('.btn.p');
        R.busy(btn, async () => {
          const ex = await R.q(sb.from('product_barcodes').select('product_id,products(trade_name,strength)').eq('barcode', c.key).maybeSingle());
          if (ex) { if (ex.product_id === id) { R.modal(''); return R.toast('هذا الباركود مربوط بهذا الصنف أصلاً'); } throw new Error(`هذا الباركود مربوط بصنف آخر: ${R.pname(ex.products)}`); }
          await R.q(sb.from('product_barcodes').insert({ barcode: c.key, product_id: id, unit_id: e.target.unit.value }));
          R.modal(''); R.toast(`رُبط الباركود ${R.showCode(c.key)} بالصنف`); R.render(); });
      };
    });
    v.onclick = async e => {
      const t = e.target;
      const eu = e.target.closest('[data-eu]'); if (eu) return unitDlg(units.find(u => u.id === eu.dataset.eu));
      const du = e.target.closest('[data-du]');
      if (du) { const u = units.find(x => x.id === du.dataset.du);
        if (await R.confirm(`حذف الوحدة «${u.name}»؟`, 'حذف', true)) R.busy(null, async () => {
          const { error } = await sb.from('product_units').delete().eq('id', u.id);
          if (error) throw new Error(/foreign key|violates/i.test(error.message) ? 'لا يمكن حذف هذه الوحدة لأنها مستعملة في فواتير أو باركودات. عدّل اسمها وعددها بدلاً من حذفها.' : error.message);
          if (u.is_default) { const rest = units.filter(x => x.id !== u.id).sort((a, z) => z.factor - a.factor)[0]; if (rest) await sb.from('product_units').update({ is_default: true }).eq('id', rest.id); }
          R.toast('حُذفت الوحدة'); R.render(); });
        return; }
      if (t.dataset.db && await R.confirm('حذف هذا الباركود؟', 'حذف', true)) R.busy(null, async () => { await R.q(sb.from('product_barcodes').delete().eq('barcode', t.dataset.db)); R.render(); });
      if (t.dataset.bs) R.busy(t, async () => { await R.rpc('set_batch_status', { b: t.dataset.bs, st: t.dataset.st }); R.toast('تغيّرت حالة الوجبة'); R.render(); });
    };
  };

  /* ================= unknown barcode: link it or create a product ================= */
  R.newProduct = prefill => { R._prefill = prefill; if (R.route().join('/') === 'products/new') R.render(); else R.go('products/new'); };

  /* what a barcode itself tells: GS1 country of registration (not always country of manufacture), batch, expiry */
  const GS1 = [[0, 139, 'أمريكا/كندا'], [300, 379, 'فرنسا'], [380, 380, 'بلغاريا'], [400, 440, 'ألمانيا'], [450, 459, 'اليابان'], [490, 499, 'اليابان'], [500, 509, 'بريطانيا'], [520, 521, 'اليونان'], [528, 528, 'لبنان'], [529, 529, 'قبرص'], [539, 539, 'إيرلندا'], [540, 549, 'بلجيكا'], [560, 560, 'البرتغال'], [590, 590, 'بولندا'], [594, 594, 'رومانيا'], [599, 599, 'هنغاريا'], [600, 601, 'جنوب أفريقيا'], [619, 619, 'تونس'], [621, 621, 'سوريا'], [622, 622, 'مصر'], [625, 625, 'الأردن'], [626, 626, 'إيران'], [627, 627, 'الكويت'], [628, 628, 'السعودية'], [629, 629, 'الإمارات'], [640, 649, 'فنلندا'], [690, 699, 'الصين'], [700, 709, 'النرويج'], [729, 729, 'فلسطين المحتلة'], [730, 739, 'السويد'], [760, 769, 'سويسرا'], [800, 839, 'إيطاليا'], [840, 849, 'إسبانيا'], [858, 858, 'سلوفاكيا'], [859, 859, 'التشيك'], [868, 869, 'تركيا'], [870, 879, 'هولندا'], [880, 880, 'كوريا الجنوبية'], [890, 890, 'الهند'], [893, 893, 'فيتنام'], [896, 896, 'باكستان'], [899, 899, 'إندونيسيا'], [900, 919, 'النمسا'], [930, 939, 'أستراليا'], [955, 955, 'ماليزيا']];
  R.gs1Info = c => {
    const out = [];
    if (/^\d{14}$/.test(c.key)) { const pre = +c.key.slice(1, 4); const g = GS1.find(([a, b]) => pre >= a && pre <= b); if (g) out.push(`مسجّل في: ${g[2]}`); }
    if (c.batch) out.push('الوجبة ' + c.batch); if (c.expiry) out.push('الانتهاء ' + c.expiry);
    return out.join(' · ');
  };
  const callAI = async (img, kind) => {
    const { data: { session } } = await sb.auth.getSession();
    const r = await fetch(window.RAZ_CONFIG.url + '/functions/v1/read-invoice', { method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: window.RAZ_CONFIG.key, Authorization: 'Bearer ' + session.access_token },
      body: JSON.stringify({ data: img.data, media_type: img.media_type, kind }) }).then(x => x.json());
    if (r.error) throw new Error(r.error); return r;
  };
  const unitsFromBox = b => {
    const per = +b.units_per_pack || 0, strip = +b.units_per_strip || 0;
    const base = /كبسول/.test(b.form || '') ? 'كبسولة' : /حقن/.test(b.form || '') ? 'أمبول' : 'حبة';
    if (!per) return {};
    if (strip > 1 && strip < per && per % strip === 0) return { base_unit: base, _u2: 'شريط', _f2: strip, _u3: 'علبة', _f3: per };
    return { base_unit: base, _u3: 'علبة', _f3: per };
  };
  R.resolveCode = raw => new Promise(res => {
    const c = R.parseCode(raw);
    const M = R.can('manage_products');
    const head = `<div class="tot"><div class="actions">${R.icon('scan-barcode', 'l')}<div><h2>باركود غير مسجّل بعد</h2><div class="ltr small" style="text-align:start">${esc(R.showCode(c.key))}</div>${R.gs1Info(c) ? `<div class="small">${esc(R.gs1Info(c))}</div>` : ''}</div></div><button class="iconbtn" data-close-btn aria-label="إغلاق">${R.icon('x', 's')}</button></div>`;
    if (!M) { R.modal(`${head}<div class="msg warn">هذا الباركود غير مربوط بأي صنف. اطلب من الصيدلاني أو المالك ربطه من صفحة الأصناف.</div>`); return res(null); }
    const sh = R.modal(`${head}
      <p class="sub" style="margin:0">الدليل الدوائي لا يحتوي باركودات، لذلك يُربط كل باركود مرة واحدة فقط، وبعدها يتعرف عليه البرنامج دائماً.</p>
      <div class="actions" style="background:var(--accSoft);border-radius:12px;padding:10px 12px">${R.icon('sparkles')}<span style="flex:1"><b>تعرّف على العلبة بالذكاء الاصطناعي</b><br><span class="small">صوّر وجه العلبة: يقرأ الاسم والتركيز والشكل والشركة وعدد الحبات، ويقارنها بأصنافك وبالدليل.</span></span>
        <label class="btn p" style="cursor:pointer">${R.icon('camera', 's')}صوّر العلبة<input type="file" id="rsPic" accept="image/*" capture="environment" style="display:none"></label></div>
      <div id="rsAI"></div>
      <label>أو اكتب اسم الدواء (التجاري أو العلمي)<input id="rsQ" autocomplete="off" placeholder="مثلاً: Augmentin أو Amoxicillin"></label>
      <div id="rsR" class="stack" style="gap:10px"></div>
      <div class="actions" style="border-top:1px solid var(--line);padding-top:12px"><span class="sub">لم تجده؟</span><button class="btn" id="rsNew">${R.icon('plus', 's')}صنف جديد يدوياً</button></div>`);
    const q = sh.querySelector('#rsQ'), box = sh.querySelector('#rsR'); let t, mine = [], refs = [];
    const draw = () => {
      box.innerHTML = (mine.length ? `<div class="small" style="font-weight:600">أصنافك — اربط الباركود بالصنف الموجود</div>${mine.map(p => `<div class="res"><span class="actions">${R.icon('package', 's')}<b class="ltr">${esc(R.pname(p))}</b><span class="small">${esc(p.generic_name)}</span></span><button class="btn p" data-link="${p.id}">ربط</button></div>`).join('')}` : '')
        + (refs.length ? `<div class="small" style="font-weight:600">الدليل الدوائي — أنشئ صنفاً جديداً منه</div>${refs.map(r => `<div class="res"><span class="actions">${R.icon('book-open', 's')}<span><b class="ltr">${esc(r.generic_name)} ${esc(r.strength)}</b> <span class="small">${esc(r.dosage_form)}${r.trade_name ? ' · ' + esc(r.trade_name) : ''}${r.company ? ' · ' + esc(r.company) : ''}</span></span></span><button class="btn" data-ref="${r.id}">إنشاء صنف</button></div>`).join('')}` : '')
        || (q.value.trim().length > 1 ? `<div class="empty">${R.icon('search')}لا نتائج — اضغط «صنف جديد يدوياً»</div>` : '');
    };
    q.oninput = () => { clearTimeout(t); t = setTimeout(async () => {
      const s = q.value.trim(); if (s.length < 2) { mine = []; refs = []; return draw(); }
      const L = like(s);
      [mine, refs] = await Promise.all([
        R.q(sb.from('products').select('id,trade_name,strength,generic_name,product_units(id,factor)').or(`trade_name.ilike.${L},generic_name.ilike.${L}`).limit(6)).catch(() => []),
        R.q(sb.from('drug_reference').select('*').or(`generic_name.ilike.${L},trade_name.ilike.${L}`).order('generic_name').limit(12)).catch(() => []),
      ]);
      if (q.value.trim() === s) draw();
    }, 220); };
    let ai = null;
    const norm = x => String(x || '').replace(/\s/g, '').toLowerCase();
    sh.querySelector('#rsPic').onchange = async e => {
      const file = e.target.files[0]; if (!file) return;
      const out = sh.querySelector('#rsAI');
      out.innerHTML = `<div class="skel"><i style="height:64px;border-radius:12px"></i></div><div class="small">جارٍ قراءة العلبة… (5 إلى 20 ثانية)</div>`;
      try {
        const r = await callAI(await R.shrinkImage(file), 'box'); ai = r.box || {};
        out.innerHTML = `<div class="card" style="padding:12px 14px;gap:6px;box-shadow:none;${ai.unsure ? 'border-color:var(--warn)' : ''}"><div class="tot"><b class="ltr">${esc(ai.trade_name || '')} ${esc(ai.strength || '')}</b>${ai.unsure ? '<span class="tag t-yel">الصورة غير واضحة — تحقق</span>' : '<span class="tag t-ok">قُرئت العلبة</span>'}</div>
          <div class="small">${esc([ai.generic_name, ai.form, ai.pack_text, ai.manufacturer, ai.country, ai.rx ? 'يحتاج وصفة' : ''].filter(Boolean).join(' · '))}</div>
          ${ai.batch_no || ai.expiry ? `<div class="small">${ai.batch_no ? 'الوجبة ' + esc(ai.batch_no) : ''} ${ai.expiry ? ' · الانتهاء ' + esc(ai.expiry) : ''}</div>` : ''}</div>`;
        q.value = ai.trade_name || ai.generic_name || ''; q.oninput();
        setTimeout(() => {   // put the closest matches first: same strength wins
          const st = norm(ai.strength);
          const sc = x => (st && norm(x.strength) === st ? 3 : 0) + (norm(x.trade_name).startsWith(norm(ai.trade_name).slice(0, 5)) ? 2 : 0) + (ai.generic_name && norm(x.generic_name).includes(norm(ai.generic_name).slice(0, 6)) ? 1 : 0);
          mine.sort((a, z) => sc(z) - sc(a)); refs.sort((a, z) => sc(z) - sc(a)); draw();
          if (!mine.length && !refs.length && ai.generic_name) { q.value = ai.generic_name; q.oninput(); }
        }, 900);
      } catch (er) { out.innerHTML = `<div class="msg err">${R.icon('circle-x')}<span>${esc(er.message || er)}</span></div>`; }
    };
    const fromAI = () => ai ? { trade_name: ai.trade_name || '', strength: ai.strength || '', generic_name: ai.generic_name || '', dosage_form: ai.form || '', manufacturer: ai.manufacturer || '', rx: !!ai.rx, ...unitsFromBox(ai) } : {};
    box.onclick = async e => {
      const b = e.target.closest('[data-link],[data-ref]'); if (!b) return;
      if (b.dataset.link) {
        const p = mine.find(x => x.id === b.dataset.link);
        const unit = [...p.product_units].sort((a, z) => z.factor - a.factor)[0];
        await R.busy(b, async () => {
          await R.q(sb.from('product_barcodes').insert({ barcode: c.key, product_id: p.id, unit_id: unit.id }));
          R.modal(''); R.toast(`رُبط الباركود بـ ${R.pname(p)} (بالوحدة الكبرى — تغيّرها من صفحة الصنف)`);
          res({ product_id: p.id, unit_id: unit.id, batch: c.batch, expiry: c.expiry });
        });
      } else {
        const r = refs.find(x => x.id === b.dataset.ref);
        await sb.from('drug_ref_barcodes').insert({ barcode: c.key, ref_id: r.id });
        R.modal(''); res(null);
        const A = fromAI();
        R.newProduct({ ...r, trade_name: A.trade_name || r.trade_name || r.generic_name, strength: A.strength || r.strength, dosage_form: r.dosage_form || A.dosage_form, manufacturer: A.manufacturer || r.company, rx: A.rx, base_unit: A.base_unit, _u2: A._u2, _f2: A._f2, _u3: A._u3, _f3: A._f3, _barcode: c.key });
      }
    };
    sh.querySelector('#rsNew').onclick = () => { R.modal(''); res(null); R.newProduct({ trade_name: q.value.trim(), ...fromAI(), _barcode: c.key }); };
    q.focus();
  });
  /* any scanned code → product, or the link/create dialog */
  R.scanToProduct = async raw => {
    const f = await R.findByCode(raw);
    if (f.product_id) return f;
    const c = R.parseCode(raw);
    const g = await R.q(sb.from('drug_ref_barcodes').select('ref_id,drug_reference(*)').eq('barcode', c.key).maybeSingle()).catch(() => null);
    if (g && R.can('manage_products')) { R.toast('الباركود معروف في الدليل؛ أكمل بيانات الصنف'); R.newProduct({ ...g.drug_reference, trade_name: g.drug_reference.trade_name || g.drug_reference.generic_name, _barcode: c.key }); return null; }
    return R.resolveCode(raw);
  };
  const isCode = s => /^\d{8,14}$/.test(s) || /^(\]|\(01\)|01\d{14})/.test(s) || s.includes('\x1d');

  /* ================= drug guide ================= */
  R.views.guideImportCheck = async () => {
    try {
      const { count } = await sb.from('drug_reference').select('id', { count: 'exact', head: true });
      if (!count) R.toast('الدليل الدوائي فارغ. افتح صفحة «الدليل الدوائي» واضغط «استيراد الدليل».', 'warn', 9000);
    } catch (e) { /* */ }
  };
  const importGuide = async btn => {
    const rows = await fetch('data/guide.json').then(r => r.json()).then(d => d.k ? d.r.map(a => Object.fromEntries(d.k.map((k, i) => [k, a[i]]).filter(([k, x]) => x !== '' && x !== null))) : d);
    const box = $('#impBox');
    await R.busy(btn, async () => {
      for (let i = 0; i < rows.length; i += 400) {
        // every row must carry every column: in a multi-row insert a missing key becomes NULL, not the column default
        const T = ['generic_name', 'strength', 'dosage_form', 'trade_name', 'company', 'country', 'section', 'grp', 'pack', 'currency', 'national_code', 'nml_number', 'source_text', 'notes'];
        const part = rows.slice(i, i + 400).map(r => ({ ...Object.fromEntries(T.map(k => [k, String(r[k] ?? '')])),
          source: r.source || 'guide', needs_review: !!r.needs_review, kimadia_price: r.kimadia_price === '' || r.kimadia_price == null ? null : +r.kimadia_price }));
        await R.q(sb.from('drug_reference').insert(part));
        box.textContent = `جارٍ الاستيراد… ${Math.min(i + 400, rows.length)} / ${rows.length}`;
      }
      delete R.cache.guideFacets; R.toast(`استُورد الدليل: ${rows.length} صنف`); R.render();
    });
  };
  R.views.guide = async (v, _a, alive) => {
    const p = new URLSearchParams(location.hash.split('?')[1] || '');
    const qs = p.get('q') || '', sec = p.get('sec') || '', form = p.get('form') || '', rev = p.get('rev') || '';
    const PER = 50, page = Math.max(1, +p.get('page') || 1);
    if (!R.cache.guideFacets) {
      let all = [];
      for (let from = 0; ; from += 1000) { const part = await R.q(sb.from('drug_reference').select('section,dosage_form').range(from, from + 999)).catch(() => []); all = all.concat(part); if (part.length < 1000) break; }
      const uniq = k => [...new Set(all.map(x => x[k]).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ar'));
      R.cache.guideFacets = { sections: uniq('section'), forms: uniq('dosage_form'), total: all.length };
    }
    const fc = R.cache.guideFacets;
    let q = sb.from('drug_reference').select('*', { count: 'exact' }).order('generic_name').order('strength').range((page - 1) * PER, page * PER - 1);
    if (qs) q = q.or(`generic_name.ilike.${like(qs)},trade_name.ilike.${like(qs)},company.ilike.${like(qs)}`);
    if (sec) q = q.eq('section', sec);
    if (form) q = q.eq('dosage_form', form);
    if (rev) q = q.eq('needs_review', true);
    const { data: rows0, count, error } = await q; if (error) throw error;
    const rows = rows0 || [];
    if (!alive()) return;
    const pages = Math.max(1, Math.ceil((count || 0) / PER));
    const M = R.can('manage_guide') || R.can('manage_products');
    const link = o => '#/guide?' + new URLSearchParams(Object.entries({ q: qs, sec, form, rev, ...o }).filter(x => x[1]));
    const opt = (list, cur) => list.map(x => `<option ${x === cur ? 'selected' : ''}>${esc(x)}</option>`).join('');
    v.innerHTML = `<div class="top"><div><h1>الدليل الدوائي العراقي</h1><div class="sub">${R.n(fc.total)} مادة في الدليل · ${R.n(count || 0)} مطابقة للعرض</div></div>
      <div class="actions">${M ? `<button class="btn" id="addRef">${R.icon('plus', 's')}مادة جديدة</button>` : ''}</div></div>
      ${!fc.total && M ? `<div class="card"><b>الدليل فارغ في القاعدة السحابية</b><p class="note">يحتوي الملف المرفق مع الموقع على 3,009 مادة من دليل وزارة الصحة وكيماديا. الاستيراد مرة واحدة ويأخذ أقل من دقيقة.</p>
        <div class="actions"><button class="btn p" id="impB">استيراد الدليل</button><span id="impBox" class="small"></span></div></div>` : ''}
      <form class="toolbar" id="gf"><label class="grow">بحث بالاسم العلمي أو التجاري أو الشركة<input type="search" name="q" value="${esc(qs)}" id="gq"></label>
        <label>القسم<select name="sec"><option value="">كل الأقسام</option>${opt(fc.sections, sec)}</select></label>
        <label>الشكل<select name="form"><option value="">كل الأشكال</option>${opt(fc.forms, form)}</select></label>
        <label class="chk" style="align-self:center"><input type="checkbox" name="rev" value="1" ${rev ? 'checked' : ''}> تحتاج مراجعة فقط</label>
        <button class="btn" type="button" data-cam="#gq">${R.icon('camera', 's')}باركود</button><button class="btn p">${R.icon('search', 's')}عرض</button>
        ${qs || sec || form || rev ? `<a class="btn" href="#/guide">${R.icon('x', 's')}مسح الفلاتر</a>` : ''}</form>
      <div class="tbl"><table><tr><th>المادة العلمية</th><th>التركيز</th><th>الشكل</th><th class="hide-s">التجاري / الشركة</th><th class="hide-s">القسم</th><th class="n">سعر كيماديا</th><th></th></tr>
        ${rows.map(r => `<tr><td class="ltr" style="text-align:start">${esc(r.generic_name)}${r.needs_review ? ' <span class="tag t-yel">مراجعة</span>' : ''}</td><td class="ltr">${esc(r.strength)}</td><td>${esc(r.dosage_form)}</td>
          <td class="hide-s">${esc(r.trade_name)}${r.company ? ' <span class="small">' + esc(r.company) + '</span>' : ''}</td><td class="hide-s small">${esc(r.section)}</td>
          <td class="n">${r.kimadia_price ? R.n(r.kimadia_price) + ' ' + esc(r.currency) : '—'}</td>
          <td><div class="actions" style="flex-wrap:nowrap;justify-content:flex-end">
            <button class="iconbtn" data-view="${r.id}" title="عرض التفاصيل" aria-label="عرض التفاصيل">${R.icon('eye', 's')}</button>
            ${M ? `<button class="iconbtn" data-edit="${r.id}" title="تعديل" aria-label="تعديل">${R.icon('pencil', 's')}</button><button class="iconbtn" data-delref="${r.id}" title="حذف" aria-label="حذف" style="color:var(--crit)">${R.icon('trash-2', 's')}</button>` : ''}
            ${R.can('manage_products') ? `<button class="btn" data-add="${r.id}">${R.icon('plus', 's')}إضافة للأصناف</button>` : ''}</div></td></tr>`).join('') || `<tr><td colspan="7"><div class="empty">${R.icon('search')}لا نتائج</div></td></tr>`}</table></div>
      ${pages > 1 ? `<div class="actions" style="justify-content:center">
        <a class="btn ${page <= 1 ? 'disabled' : ''}" href="${link({ page: Math.max(1, page - 1) })}" ${page <= 1 ? 'aria-disabled="true" style="pointer-events:none;opacity:.45"' : ''}>${R.icon('chevron-right', 's')}السابق</a>
        <span class="sub num">صفحة ${page} من ${pages}</span>
        <a class="btn" href="${link({ page: Math.min(pages, page + 1) })}" ${page >= pages ? 'aria-disabled="true" style="pointer-events:none;opacity:.45"' : ''}>التالي${R.icon('chevron-left', 's')}</a></div>` : ''}`;
    $('#impB') && ($('#impB').onclick = e => importGuide(e.currentTarget));
    $('#gf').onsubmit = async e => {
      e.preventDefault(); const raw = e.target.q.value.trim();
      if (isCode(raw)) { const f = await R.scanToProduct(raw).catch(R.err); if (f?.product_id) { R.toast('هذا الباركود مرتبط بصنف عندك'); R.go('products/' + f.product_id); } return; }
      const fd = new FormData(e.target); location.hash = '#/guide?' + new URLSearchParams([...fd].filter(x => x[1]));
    };
    v.onclick = async e => {
      const vw = e.target.closest('[data-view]');
      if (vw) { const r = rows.find(x => x.id === vw.dataset.view); const L = [['الاسم العلمي', r.generic_name], ['التركيز', r.strength], ['الشكل', r.dosage_form], ['الاسم التجاري', r.trade_name], ['الشركة', r.company], ['البلد', r.country], ['القسم', r.section], ['المجموعة', r.grp], ['التعبئة', r.pack], ['سعر كيماديا', r.kimadia_price ? R.n(r.kimadia_price) + ' ' + (r.currency || '') : ''], ['الرمز الوطني', r.national_code], ['رقم القائمة الأساسية', r.nml_number], ['المصدر', r.source], ['ملاحظات', r.notes], ['النص الأصلي', r.source_text]].filter(x => x[1]);
        const sh = R.modal(`<div class="tot"><h2 class="ltr">${esc(r.generic_name)} ${esc(r.strength)}</h2><button class="iconbtn" data-close-btn aria-label="إغلاق">${R.icon('x', 's')}</button></div><dl class="kv">${L.map(([k, x]) => `<dt>${k}</dt><dd>${esc(x)}</dd>`).join('')}</dl>
          <div class="actions">${M ? `<button class="btn" id="vEd">${R.icon('pencil', 's')}تعديل</button>` : ''}${R.can('manage_products') ? `<button class="btn p" id="vAdd">${R.icon('plus', 's')}إضافة للأصناف</button>` : ''}</div>`);
        sh.querySelector('#vEd') && (sh.querySelector('#vEd').onclick = () => { R.modal(''); editRef(r); });
        sh.querySelector('#vAdd') && (sh.querySelector('#vAdd').onclick = () => { R.modal(''); R.newProduct({ ...r, trade_name: r.trade_name || r.generic_name }); });
        return; }
      const dl = e.target.closest('[data-delref]');
      if (dl) { const r = rows.find(x => x.id === dl.dataset.delref);
        if (await R.confirm(`حذف «${r.generic_name} ${r.strength || ''}» من الدليل؟ الأصناف المضافة منه تبقى كما هي.`, 'حذف', true))
          R.busy(null, async () => { await R.q(sb.from('drug_reference').delete().eq('id', r.id)); delete R.cache.guideFacets; R.toast('حُذفت المادة من الدليل'); R.render(); });
        return; }
      const ed = e.target.closest('[data-edit]');
      if (ed) return editRef(rows.find(x => x.id === ed.dataset.edit));
      const ad = e.target.closest('[data-add]'); if (!ad) return;
      const r = rows.find(x => x.id === ad.dataset.add);
      R.newProduct({ ...r, trade_name: r.trade_name || r.generic_name });
    };
    const editRef = async r => {
      const F = (k, l, ltr) => `<label>${l}<input name="${k}" value="${esc(r[k] ?? '')}" ${ltr ? 'dir="ltr"' : ''}></label>`;
      const a = await R.ask('تعديل مادة في الدليل', F('generic_name', 'الاسم العلمي', 1) + F('strength', 'التركيز', 1) + F('dosage_form', 'الشكل') + F('trade_name', 'الاسم التجاري', 1)
        + F('company', 'الشركة') + F('country', 'البلد') + F('section', 'القسم') + F('pack', 'التعبئة') + `<label>سعر كيماديا<input name="kimadia_price" type="number" step="any" value="${r.kimadia_price ?? ''}"></label>` + `<label class="full">ملاحظات<input name="notes" value="${esc(r.notes ?? '')}"></label>`);
      if (!a) return;
      R.busy(null, async () => { await R.q(sb.from('drug_reference').update({ ...a, kimadia_price: a.kimadia_price === '' ? null : +a.kimadia_price, needs_review: false }).eq('id', r.id)); R.toast('حُفظ التعديل'); R.render(); });
    };
    $('#addRef') && ($('#addRef').onclick = async () => {
      const a = await R.ask('مادة جديدة في الدليل', `<label>الاسم العلمي<input name="generic_name" required dir="ltr"></label><label>التركيز<input name="strength" dir="ltr"></label><label>الشكل<input name="dosage_form"></label>
        <label>الاسم التجاري<input name="trade_name" dir="ltr"></label><label>الشركة<input name="company"></label><label>القسم<input name="section"></label>`);
      if (a) R.busy(null, async () => { await R.q(sb.from('drug_reference').insert({ ...a, source: 'manual' })); delete R.cache.guideFacets; R.toast('أُضيفت'); location.hash = '#/guide?q=' + encodeURIComponent(a.generic_name); });
    });
  };
})();
