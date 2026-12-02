/* RAZ web — customers, suppliers, alerts, shift & expenses, treasury */
(() => {
  const R = window.RAZ, { sb, esc, $, $$ } = R;
  const like = q => `%${q.trim().replace(/[%_,()]/g, ' ')}%`;

  const payDlg = async (dir, party, name) => {
    const a = await R.ask(dir === 'in' ? `قبض من ${name}` : `دفع إلى ${name}`, `<label>المبلغ<input name="amount" type="number" min="1" step="any" required autofocus></label>
      <label>العملة<select name="currency"><option>IQD</option><option>USD</option></select></label><label>سعر الدولار<input name="rate" type="number" step="any" value="${R.st?.usd_rate || ''}"></label>
      <label>الطريقة<select name="method"><option value="cash">نقداً</option><option value="transfer">حوالة / بنك</option><option value="wallet">محفظة</option></select></label><label class="full">ملاحظات<input name="notes"></label>`, 'تسجيل');
    if (!a) return;
    await R.busy(null, async () => {
      const r = await R.rpc('record_payment', { direction: dir, party, amount: +a.amount, currency: a.currency, usd_rate: a.currency === 'USD' ? +a.rate : null, method: a.method, notes: a.notes });
      R.toast(`سُجل ${R.money(r.amount_iqd)}${+r.unallocated ? ` (منها ${R.money(r.unallocated)} دفعة مقدمة)` : ''}`); R.render();
    });
  };

  /* ================= customers ================= */
  R.views.customers = async (v, [id], alive) => {
    if (id) return customerDetail(v, id, alive);
    const qs = new URLSearchParams(location.hash.split('?')[1] || '').get('q') || '';
    let q = sb.from('customers').select('*').eq('is_active', true).order('name').limit(300);
    if (qs) q = q.or(`name.ilike.${like(qs)},phone.ilike.${like(qs)}`);
    const rows = await R.q(q);
    const bal = await Promise.all(rows.map(c => R.rpc('customer_balance', { c: c.id }).catch(() => 0)));
    if (!alive()) return;
    v.innerHTML = `<div class="top"><div><h1>الزبائن</h1><div class="sub">الديون الكلية: ${R.money(bal.reduce((t, b) => t + +b, 0))}</div></div><div class="actions"><button class="btn p" id="newC">+ زبون</button></div></div>
      <form class="toolbar" id="cf"><label class="grow">بحث<input type="search" name="q" value="${esc(qs)}"></label><button class="btn">بحث</button></form>
      <div class="tbl"><table><tr><th>الاسم</th><th>الهاتف</th><th class="n">سقف الدين</th><th class="n">الرصيد المستحق</th></tr>
      ${rows.map((c, i) => `<tr class="click" data-href="#/customers/${c.id}"><td><b>${esc(c.name)}</b></td><td class="ltr">${esc(c.phone)}</td><td class="n">${c.credit_limit === null ? 'بلا حد' : R.money(c.credit_limit)}</td><td class="n ${+bal[i] > 0 ? 'neg' : ''}">${R.money(bal[i])}</td></tr>`).join('') || '<tr><td colspan="4" class="empty">لا زبائن</td></tr>'}</table></div>`;
    $('#cf').onsubmit = e => { e.preventDefault(); location.hash = '#/customers?' + new URLSearchParams(new FormData(e.target)); };
    v.onclick = e => { const tr = e.target.closest('[data-href]'); if (tr) location.hash = tr.dataset.href; };
    $('#newC').onclick = () => editCustomer(null);
  };
  const editCustomer = async c => {
    const a = await R.ask(c ? 'تعديل الزبون' : 'زبون جديد', `<label>الاسم<input name="name" required value="${esc(c?.name)}"></label><label>الهاتف<input name="phone" dir="ltr" value="${esc(c?.phone)}"></label>
      <label>سقف الدين (فارغ = بلا حد، 0 = نقدي فقط)<input name="credit_limit" type="number" min="0" value="${c?.credit_limit ?? ''}"></label><label>مهلة السداد (يوم)<input name="terms_days" type="number" min="0" value="${c?.terms_days ?? 30}"></label>
      <label>رصيد افتتاحي (دين سابق)<input name="opening_balance" type="number" step="any" value="${c?.opening_balance ?? 0}"></label><label class="full">ملاحظات<input name="notes" value="${esc(c?.notes)}"></label>`);
    if (!a) return;
    const row = { name: a.name, phone: a.phone, credit_limit: a.credit_limit === '' ? null : +a.credit_limit, terms_days: +a.terms_days || 0, opening_balance: +a.opening_balance || 0, notes: a.notes };
    R.busy(null, async () => { if (c) await R.q(sb.from('customers').update(row).eq('id', c.id)); else await R.q(sb.from('customers').insert(row)); R.toast('حُفظ'); R.render(); });
  };
  const customerDetail = async (v, id, alive) => {
    const [c, sales, pays, bal] = await Promise.all([
      R.q(sb.from('customers').select('*').eq('id', id).single()),
      R.q(sb.from('sales').select('id,number,sold_at,total,paid,payment_method,status,due_date').eq('customer_id', id).order('sold_at', { ascending: false }).limit(200)),
      R.q(sb.from('payments').select('*').eq('customer_id', id).order('paid_at', { ascending: false }).limit(200)),
      R.rpc('customer_balance', { c: id }),
    ]);
    if (!alive()) return;
    v.innerHTML = `<div class="top"><div><h1>${esc(c.name)}</h1><div class="sub ltr" style="text-align:start">${esc(c.phone)}</div></div>
      <div class="actions">${R.can('receive_payment') ? '<button class="btn p" id="payC">قبض دفعة</button>' : ''}${R.can('manage_customers') ? '<button class="btn" id="edC">تعديل</button>' : ''}<button class="btn" id="prC">طباعة كشف</button><a class="btn" href="#/customers">رجوع</a></div></div>
      <div class="grid4"><div class="card kpi"><span>الرصيد المستحق</span><b class="${bal > 0 ? 'neg' : ''}">${R.money(bal)}</b></div><div class="card kpi"><span>سقف الدين</span><b>${c.credit_limit === null ? 'بلا حد' : R.money(c.credit_limit)}</b></div>
        <div class="card kpi"><span>مهلة السداد</span><b>${c.terms_days} يوم</b></div><div class="card kpi"><span>رصيد افتتاحي</span><b>${R.money(c.opening_balance)}</b></div></div>
      <div id="stmt"><h2>الفواتير</h2><div class="tbl"><table><tr><th>الرقم</th><th>التاريخ</th><th>الدفع</th><th>الاستحقاق</th><th class="n">المبلغ</th><th></th></tr>
        ${sales.map(s => `<tr class="click" data-href="#/sales/${s.id}"><td class="ltr">${esc(s.number)}</td><td>${R.dt(s.sold_at)}</td><td>${R.METHOD[s.payment_method]}</td><td>${s.payment_method === 'credit' ? R.d(s.due_date) : '—'}</td><td class="n">${R.money(s.total)}</td><td>${s.status === 'cancelled' ? '<span class="tag t-crit">ملغاة</span>' : ''}</td></tr>`).join('') || '<tr><td colspan="6" class="empty">لا فواتير</td></tr>'}</table></div>
      <h2 style="margin-top:14px">الدفعات المقبوضة</h2><div class="tbl"><table><tr><th>التاريخ</th><th>الطريقة</th><th class="n">المبلغ</th><th>ملاحظات</th><th></th></tr>
        ${pays.map(p => `<tr><td>${R.dt(p.paid_at)}</td><td>${R.METHOD[p.method]}</td><td class="n">${R.money(p.amount_iqd)}${p.currency === 'USD' ? ` <span class="small">($${R.n(p.amount)})</span>` : ''}</td><td class="small">${esc(p.notes)}</td>
          <td>${p.status === 'cancelled' ? '<span class="tag t-crit">ملغاة</span>' : R.can('cancel_sales') ? `<button class="btn d" data-cp="${p.id}">إلغاء</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">لا دفعات</td></tr>'}</table></div></div>`;
    $('#payC') && ($('#payC').onclick = () => payDlg('in', id, c.name));
    $('#edC') && ($('#edC').onclick = () => editCustomer(c));
    $('#prC').onclick = () => R.print(`<div style="padding:10mm"><h1>كشف حساب: ${esc(c.name)}</h1><p>${esc(R.st?.name)} · ${R.today()} · الرصيد المستحق: <b>${R.money(bal)}</b></p>${$('#stmt').innerHTML}</div>`);
    v.onclick = async e => {
      const tr = e.target.closest('[data-href]'); if (tr) location.hash = tr.dataset.href;
      const p = e.target.dataset.cp; if (p && await R.confirm('إلغاء هذه الدفعة؟', 'إلغاء الدفعة', true)) R.busy(null, async () => { await R.rpc('cancel_payment', { pay: p }); R.render(); });
    };
  };

  /* ================= suppliers ================= */
  R.views.suppliers = async (v, [id], alive) => {
    if (id) return supplierDetail(v, id, alive);
    const rows = await R.q(sb.from('suppliers').select('*').order('name'));
    const bal = await Promise.all(rows.map(s => R.rpc('supplier_balance', { s: s.id }).catch(() => 0)));
    if (!alive()) return;
    v.innerHTML = `<div class="top"><div><h1>الموردون</h1><div class="sub">المستحق للموردين: ${R.money(bal.reduce((t, b) => t + +b, 0))}</div></div><div class="actions"><button class="btn p" id="newS">+ مورد</button></div></div>
      <div class="tbl"><table><tr><th>الاسم</th><th>الهاتف</th><th class="n">مهلة الدفع</th><th class="n">المستحق له</th></tr>
      ${rows.map((s, i) => `<tr class="click" data-href="#/suppliers/${s.id}"><td><b>${esc(s.name)}</b>${s.is_active ? '' : ' <span class="tag t-crit">موقوف</span>'}</td><td class="ltr">${esc(s.phone)}</td><td class="n">${s.terms_days} يوم</td><td class="n ${+bal[i] > 0 ? 'neg' : ''}">${R.money(bal[i])}</td></tr>`).join('') || '<tr><td colspan="4" class="empty">لا موردين</td></tr>'}</table></div>`;
    v.onclick = e => { const tr = e.target.closest('[data-href]'); if (tr) location.hash = tr.dataset.href; };
    $('#newS').onclick = () => editSupplier(null);
  };
  const editSupplier = async s => {
    const a = await R.ask(s ? 'تعديل المورد' : 'مورد جديد', `<label>الاسم<input name="name" required value="${esc(s?.name)}"></label><label>الهاتف<input name="phone" dir="ltr" value="${esc(s?.phone)}"></label>
      <label>العنوان<input name="address" value="${esc(s?.address)}"></label><label>مهلة الدفع (يوم)<input name="terms_days" type="number" min="0" value="${s?.terms_days ?? 30}"></label>
      <label>رصيد افتتاحي (له علينا)<input name="opening_balance" type="number" step="any" value="${s?.opening_balance ?? 0}"></label>${s ? `<label class="chk"><input type="checkbox" name="is_active" ${s.is_active ? 'checked' : ''}> فعّال</label>` : ''}<label class="full">ملاحظات<input name="notes" value="${esc(s?.notes)}"></label>`);
    if (!a) return;
    const row = { name: a.name, phone: a.phone, address: a.address, terms_days: +a.terms_days || 0, opening_balance: +a.opening_balance || 0, notes: a.notes };
    if (s) row.is_active = a.is_active;
    R.busy(null, async () => { if (s) await R.q(sb.from('suppliers').update(row).eq('id', s.id)); else await R.q(sb.from('suppliers').insert(row)); R.forget('suppliers'); R.toast('حُفظ'); R.render(); });
  };
  const supplierDetail = async (v, id, alive) => {
    const [s, purch, pays, bal, cons] = await Promise.all([
      R.q(sb.from('suppliers').select('*').eq('id', id).single()),
      R.q(sb.from('purchases').select('id,number,invoice_date,total,consignment_value,status,payment_type').eq('supplier_id', id).neq('status', 'draft').order('invoice_date', { ascending: false })),
      R.q(sb.from('payments').select('*').eq('supplier_id', id).order('paid_at', { ascending: false })),
      R.rpc('supplier_balance', { s: id }), R.rpc('consignment_sold', { s: id }).catch(() => 0),
    ]);
    if (!alive()) return;
    v.innerHTML = `<div class="top"><div><h1>${esc(s.name)}</h1><div class="sub">${esc(s.phone)} ${esc(s.address)}</div></div>
      <div class="actions">${R.can('pay_supplier') ? '<button class="btn p" id="payS">دفع للمورد</button>' : ''}${R.can('manage_suppliers') ? '<button class="btn" id="edS">تعديل</button>' : ''}<a class="btn" href="#/suppliers">رجوع</a></div></div>
      <div class="grid4"><div class="card kpi"><span>المستحق للمورد</span><b class="${bal > 0 ? 'neg' : ''}">${R.money(bal)}</b></div><div class="card kpi"><span>مباع من بضاعة الأمانة</span><b>${R.money(cons)}</b><i>يُسدد عند البيع</i></div>
        <div class="card kpi"><span>مهلة الدفع</span><b>${s.terms_days} يوم</b></div><div class="card kpi"><span>رصيد افتتاحي</span><b>${R.money(s.opening_balance)}</b></div></div>
      <h2>فواتير الشراء</h2><div class="tbl"><table><tr><th>الرقم</th><th>التاريخ</th><th>الدفع</th><th class="n">المبلغ</th><th class="n">أمانة</th></tr>
        ${purch.map(p => `<tr class="click" data-href="#/purchases/${p.id}"><td class="ltr">${esc(p.number)}</td><td>${R.d(p.invoice_date)}</td><td>${p.payment_type === 'cash' ? 'نقدي' : 'آجل'}</td><td class="n">${R.money(p.total)}</td><td class="n">${+p.consignment_value ? R.money(p.consignment_value) : '—'}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">لا فواتير</td></tr>'}</table></div>
      <h2>الدفعات</h2><div class="tbl"><table><tr><th>التاريخ</th><th>الطريقة</th><th class="n">المبلغ</th><th>ملاحظات</th><th></th></tr>
        ${pays.map(p => `<tr><td>${R.dt(p.paid_at)}</td><td>${R.METHOD[p.method]}</td><td class="n">${R.money(p.amount_iqd)}</td><td class="small">${esc(p.notes)}</td><td>${p.status === 'cancelled' ? '<span class="tag t-crit">ملغاة</span>' : R.can('cancel_sales') ? `<button class="btn d" data-cp="${p.id}">إلغاء</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">لا دفعات</td></tr>'}</table></div>`;
    $('#payS') && ($('#payS').onclick = () => payDlg('out', id, s.name));
    $('#edS') && ($('#edS').onclick = () => editSupplier(s));
    v.onclick = async e => {
      const tr = e.target.closest('[data-href]'); if (tr) location.hash = tr.dataset.href;
      const p = e.target.dataset.cp; if (p && await R.confirm('إلغاء هذه الدفعة؟', 'إلغاء الدفعة', true)) R.busy(null, async () => { await R.rpc('cancel_payment', { pay: p }); R.render(); });
    };
  };

  /* ================= alerts ================= */
  const AL = [
    ['expired', 'منتهية الصلاحية', 'crit'], ['near', 'تقترب من الانتهاء', 'warn'], ['out', 'نفد', 'crit'], ['low', 'تحت الحد الأدنى', 'yel'],
    ['stagnant', 'راكدة', 'yel'], ['overdue', 'ديون متأخرة', 'warn'], ['limit', 'تجاوز سقف الدين', 'warn'], ['supplier', 'مستحقات موردين', 'yel'],
    ['loss', 'بيع بخسارة', 'crit'], ['short', 'استلام بصلاحية قصيرة', 'yel'],
  ];
  R.views.alerts = async (v, [k], alive) => {
    const a = await R.rpc('alerts'); R.alerts = a; if (!alive()) return;
    const cur = k || AL.find(x => a[x[0]]?.length)?.[0] || 'expired';
    const rows = a[cur] || [];
    const head = {
      expired: ['الصنف', 'الوجبة', 'الانتهاء', 'الكمية'], near: ['الصنف', 'الوجبة', 'الانتهاء', 'الكمية'], out: ['الصنف', 'الرصيد', 'الحد الأدنى'], low: ['الصنف', 'الرصيد', 'الحد الأدنى'],
      stagnant: ['الصنف', 'الرصيد', 'آخر بيع'], overdue: ['الزبون', 'الهاتف', 'المبلغ', 'أقدم استحقاق'], limit: ['الزبون', 'الرصيد', 'السقف'], supplier: ['المورد', 'الفاتورة', 'الاستحقاق', 'المبلغ'],
      loss: ['الصنف', 'الفاتورة', 'الوقت', 'البيع', 'الكلفة'], short: ['الصنف', 'الوجبة', 'الانتهاء', 'الاستلام'],
    }[cur];
    const cell = r => ({
      expired: [esc(r.name), esc(r.batch_no), R.expTag(r.expiry), r.qty], near: [esc(r.name), esc(r.batch_no), R.expTag(r.expiry) + ` <span class="small">${R.daysTo(r.expiry)} يوم</span>`, r.qty],
      out: [esc(r.name), r.qty, r.min_stock], low: [esc(r.name), r.qty + ' ' + esc(r.base_unit), r.min_stock], stagnant: [esc(r.name), r.qty, R.d(r.last_sale)],
      overdue: [esc(r.name), esc(r.phone), R.money(r.amount), R.d(r.oldest)], limit: [esc(r.name), R.money(r.balance), R.money(r.credit_limit)],
      supplier: [esc(r.name), esc(r.number), `<span class="${r.overdue ? 'neg' : ''}">${R.d(r.due)}</span>`, R.money(r.amount)],
      loss: [esc(r.name), esc(r.number), R.dt(r.sold_at), R.n(r.net_value), R.n(r.cost_total)], short: [esc(r.name), esc(r.batch_no), R.d(r.expiry), R.d(r.received_at)],
    }[cur]);
    const link = r => r.product_id ? `#/products/${r.product_id}` : r.customer_id ? `#/customers/${r.customer_id}` : r.purchase_id ? `#/purchases/${r.purchase_id}` : r.sale_id ? `#/sales/${r.sale_id}` : '';
    v.innerHTML = `<div class="top"><h1>التنبيهات</h1>${['expired', 'near'].includes(cur) && rows.length && R.can('write_off') ? '<a class="btn" href="#/stock/vouchers">إتلاف المنتهي بإذن</a>' : ''}</div>
      <div class="tabs">${AL.map(([key, l]) => `<a href="#/alerts/${key}" class="${key === cur ? 'on' : ''}">${l}${a[key]?.length ? `<span class="pill">${a[key].length}</span>` : ''}</a>`).join('')}</div>
      <div class="tbl"><table><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr>${rows.map(r => `<tr class="click" data-href="${link(r)}">${cell(r).map(c => `<td>${c}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${head.length}" class="empty">لا شيء هنا 👍</td></tr>`}</table></div>`;
    v.onclick = e => { const tr = e.target.closest('[data-href]'); if (tr?.dataset.href) location.hash = tr.dataset.href; };
  };

  /* ================= shift, expenses, income ================= */
  R.views.shift = async (v, _a, alive) => {
    const sh = await R.q(sb.from('shifts').select('*').eq('cashier_id', R.me.id).eq('status', 'open').maybeSingle());
    const [sum, et, it, trs, exps, past] = await Promise.all([
      sh ? R.rpc('shift_summary', { s: sh.id }) : null, R.list('expense_types'), R.list('income_types'), R.list('treasuries'),
      R.q(sb.from('expenses').select('*,expense_types(name)').order('spent_at', { ascending: false }).limit(40)),
      R.q(sb.from('shifts').select('*,profiles(display_name,username)').eq('status', 'closed').order('closed_at', { ascending: false }).limit(15)),
    ]);
    if (!alive()) return;
    const L = (l, x, cls = '') => `<div class="li"><span>${l}</span><b class="num ${cls}">${R.money(x)}</b></div>`;
    v.innerHTML = `<div class="top"><h1>الوردية والمصاريف</h1><div class="actions">${R.can('expenses') ? '<button class="btn" id="expB">+ مصروف</button><button class="btn" id="incB">+ إيراد آخر</button>' : ''}</div></div>
      ${sh ? `<div class="row"><div class="card" style="flex:1;min-width:300px"><h2>ورديتي — منذ ${R.dt(sh.opened_at)}</h2>
        ${L('افتتاحي', sum.opening)}${L('مبيعات نقدية', sum.cash_sales)}${L('مقبوضات ديون', sum.receipts)}${L('إيرادات أخرى', sum.incomes)}${L('مرتجعات نقدية', -sum.refunds, 'neg')}${L('مصاريف من الدرج', -sum.expenses, 'neg')}${L('دفع لموردين', -sum.supplier_out, 'neg')}
        <div class="tot"><span>المتوقع في الدرج</span><span class="big">${R.money(sum.expected)}</span></div>
        <div class="small">آجل: ${R.money(sum.credit_sales)} · محفظة: ${R.money(sum.wallet_sales)} · ${sum.invoices} فاتورة</div></div>
        <div class="card" style="flex:1;min-width:280px"><h2>إغلاق الوردية</h2><form class="stack" id="csF"><label>النقد المعدود فعلاً في الدرج<input name="counted" type="number" min="0" step="250" required></label><label>ملاحظات<input name="notes"></label><button class="btn p">إغلاق الوردية</button></form></div></div>`
      : `<div class="card"><b>لا وردية مفتوحة.</b> ${R.can('sell') ? '<a href="#/pos">افتحها من نقطة البيع</a>' : ''}</div>`}
      <h2>آخر المصاريف</h2><div class="tbl"><table><tr><th>الوقت</th><th>النوع</th><th>إلى</th><th>من</th><th class="n">المبلغ</th><th></th></tr>
        ${exps.map(e => `<tr><td>${R.dt(e.spent_at)}</td><td>${esc(e.expense_types?.name)}</td><td>${esc(e.paid_to)}</td><td>${e.from_drawer ? 'الدرج' : esc(trs.find(t => t.id === e.treasury_id)?.name || '')}</td><td class="n">${R.money(e.amount_iqd)}</td>
          <td>${e.status === 'cancelled' ? '<span class="tag t-crit">ملغى</span>' : R.can('cancel_sales') ? `<button class="btn d" data-ce="${e.id}">إلغاء</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="6" class="empty">لا مصاريف</td></tr>'}</table></div>
      ${past.length ? `<h2>آخر الورديات المغلقة</h2><div class="tbl"><table><tr><th>الكاشير</th><th>من</th><th>إلى</th><th class="n">المتوقع</th><th class="n">المعدود</th><th class="n">الفرق</th></tr>
        ${past.map(s => `<tr><td>${esc(s.profiles?.display_name || s.profiles?.username)}</td><td>${R.dt(s.opened_at)}</td><td>${R.dt(s.closed_at)}</td><td class="n">${R.money(s.expected)}</td><td class="n">${R.money(s.counted)}</td><td class="n ${+s.difference < 0 ? 'neg' : ''}">${R.money(s.difference)}</td></tr>`).join('')}</table></div>` : ''}`;
    $('#csF') && ($('#csF').onsubmit = e => {
      e.preventDefault();
      R.busy(e.submitter, async () => {
        const r = await R.rpc('close_shift', { counted: +e.target.counted.value, notes: e.target.notes.value });
        R.toast(`أُغلقت الوردية. الفرق: ${R.money(r.difference ?? (+e.target.counted.value - sum.expected))}`, +r.difference ? 'warn' : 'ok', 8000); R.render();
      });
    });
    const trOpts = R.opts(trs.filter(t => t.is_active));
    $('#expB') && ($('#expB').onclick = async () => {
      const a = await R.ask('مصروف', `<label>النوع<select name="t">${R.opts(et)}</select></label><label>المبلغ<input name="amt" type="number" min="1" required></label><label>المدفوع إليه<input name="to"></label>
        <label>يُدفع من<select name="src">${sh ? '<option value="drawer">درج الوردية</option>' : ''}${trOpts}</select></label><label class="full">ملاحظات<input name="notes"></label>`);
      if (a) R.busy(null, async () => { await R.rpc('record_expense', { type_id: a.t, amount: +a.amt, paid_to: a.to, from_drawer: a.src === 'drawer', treasury: a.src === 'drawer' ? null : a.src, notes: a.notes }); R.toast('سُجل المصروف'); R.render(); });
    });
    $('#incB') && ($('#incB').onclick = async () => {
      const a = await R.ask('إيراد آخر (خدمة)', `<label>النوع<select name="t">${R.opts(it)}</select></label><label>المبلغ<input name="amt" type="number" min="1" required></label>
        <label>يدخل إلى<select name="dst">${sh ? '<option value="drawer">درج الوردية</option>' : ''}${trOpts}</select></label><label class="full">ملاحظات<input name="notes"></label>`);
      if (a) R.busy(null, async () => { await R.rpc('record_income', { type_id: a.t, amount: +a.amt, to_drawer: a.dst === 'drawer', treasury: a.dst === 'drawer' ? null : a.dst, notes: a.notes }); R.toast('سُجل الإيراد'); R.render(); });
    });
    v.onclick = async e => { const x = e.target.dataset.ce; if (x && await R.confirm('إلغاء المصروف؟', 'إلغاء', true)) R.busy(null, async () => { await R.rpc('cancel_expense', { e: x }); R.render(); }); };
  };

  /* ================= treasury ================= */
  R.views.treasury = async (v, [tid], alive) => {
    R.forget('treasuries');
    const trs = await R.list('treasuries');
    const bals = await Promise.all(trs.map(t => R.rpc('treasury_balance', { t: t.id })));
    const cur = tid || trs[0]?.id;
    const ent = cur ? await R.q(sb.from('treasury_entries').select('*').eq('treasury_id', cur).order('at', { ascending: false }).limit(200)) : [];
    if (!alive()) return;
    v.innerHTML = `<div class="top"><h1>الخزينة</h1><div class="actions"><button class="btn p" id="trB">تحويل بين الخزائن</button><button class="btn" id="newT">+ خزينة</button></div></div>
      <div class="grid3">${trs.map((t, i) => `<a class="card kpi" href="#/treasury/${t.id}" style="text-decoration:none;color:inherit;${t.id === cur ? 'border-color:var(--acc)' : ''}"><span>${esc(t.name)}</span><b class="${bals[i] < 0 ? 'neg' : ''}">${R.money(bals[i])}</b></a>`).join('')}</div>
      <p class="note">نقد الورديات المفتوحة يبقى في درج الكاشير حتى إغلاق الوردية، ثم يُرحّل إلى الصندوق الرئيسي.</p>
      <div class="tbl"><table><tr><th>الوقت</th><th>النوع</th><th>البيان</th><th class="n">المبلغ</th></tr>${ent.map(x => `<tr><td>${R.dt(x.at)}</td><td>${esc(x.kind)}</td><td class="small">${esc(x.note)}</td><td class="n ${x.amount < 0 ? 'neg' : 'pos-ok'}">${R.money(x.amount)}</td></tr>`).join('') || '<tr><td colspan="4" class="empty">لا حركات</td></tr>'}</table></div>`;
    $('#trB').onclick = async () => {
      const a = await R.ask('تحويل بين الخزائن', `<label>من<select name="s">${R.opts(trs)}</select></label><label>إلى<select name="d">${R.opts(trs)}</select></label><label>المبلغ<input name="amt" type="number" min="1" required></label><label class="full">ملاحظة<input name="note"></label>`, 'تحويل');
      if (a) R.busy(null, async () => { await R.rpc('treasury_transfer', { src: a.s, dst: a.d, amount: +a.amt, note: a.note }); R.toast('تم التحويل'); R.render(); });
    };
    $('#newT').onclick = async () => {
      const a = await R.ask('خزينة جديدة', '<label>الاسم<input name="name" required></label><label>النوع<select name="kind"><option value="cash">نقد</option><option value="bank">بنك</option><option value="wallet">محفظة</option></select></label><label>رصيد افتتاحي<input name="ob" type="number" value="0"></label>');
      if (a) R.busy(null, async () => { await R.q(sb.from('treasuries').insert({ name: a.name, kind: a.kind, opening_balance: +a.ob || 0 })); R.render(); });
    };
  };
})();
