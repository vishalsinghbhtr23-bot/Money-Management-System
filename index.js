/* FinTrack – Smart Money Manager (vanilla JS, data stored in localStorage) */

const KEY = 'fintrack_v1';
const CATS = {
    income: ['Salary', 'Freelancing', 'Business', 'Investments', 'Scholarship', 'Other'],
    expense: ['Food', 'Shopping', 'Transportation', 'Education', 'Entertainment', 'Healthcare', 'Bills', 'Rent', 'Other'],
};
const METHODS = ['UPI', 'Cash', 'Debit Card', 'Credit Card', 'Bank Transfer', 'Net Banking', 'Other'];
const LOCALES = { INR: 'en-IN', USD: 'en-US', EUR: 'de-DE', GBP: 'en-GB' };
const PALETTE = ['#10b981', '#3b82f6', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899', '#14b8a6', '#f97316', '#84a98c'];
const PAGE_TITLES = {
    dashboard: 'Dashboard', transactions: 'Transactions', income: 'Income', expenses: 'Expenses',
    budgets: 'Budgets', goals: 'Savings Goals', reports: 'Reports & Analytics', settings: 'Settings',
};

/* ---------- Helpers ---------- */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const set = (id, text) => { $('#' + id).textContent = text; };
const pad = n => String(n).padStart(2, '0');
const dateStr = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayKey = () => dateStr(new Date()).slice(0, 7);
// Shift a "YYYY-MM" key by a number of months (safe across time zones)
const shiftMonth = (key, off) => {
    const [y, m] = key.split('-').map(Number);
    const d = new Date(y, m - 1 + off, 1);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
};
const monthOffset = off => shiftMonth(todayKey(), off);
const monthName = key => { const [y, m] = key.split('-'); return new Date(+y, +m - 1, 1).toLocaleString('en', { month: 'long', year: 'numeric' }); };
const shortLabel = key => { const [y, m] = key.split('-'); return new Date(+y, +m - 1, 1).toLocaleString('en', { month: 'short' }); };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => new Intl.NumberFormat(LOCALES[state.currency], { style: 'currency', currency: state.currency, maximumFractionDigits: 0 }).format(n);

/* ---------- State & storage ---------- */
function defaultState() {
    return { currency: 'INR', theme: 'dark', transactions: [], budgets: { overall: 0, categories: {} }, goals: [] };
}

// Realistic sample data shown to first-time users
function sampleState() {
    const s = defaultState();
    const tpl = [
        ['income', 'Salary', 'Monthly stipend', 25000, 1, 'Bank Transfer'],
        ['income', 'Freelancing', 'Logo design project', 6000, 10, 'UPI'],
        ['expense', 'Rent', 'Hostel / PG rent', 7000, 2, 'Bank Transfer'],
        ['expense', 'Food', 'Groceries & mess', 2400, 5, 'UPI'],
        ['expense', 'Transportation', 'Metro recharge', 800, 7, 'UPI'],
        ['expense', 'Education', 'Course e-books', 1200, 9, 'Credit Card'],
        ['expense', 'Entertainment', 'Movie night', 500, 4, 'UPI'],
        ['expense', 'Bills', 'Mobile & internet', 750, 3, 'Net Banking'],
    ];
    [-2, -1, 0].forEach(off => tpl.forEach(([type, category, title, amount, day, method]) => {
        s.transactions.push({ id: uid(), type, category, title, amount, date: `${monthOffset(off)}-${pad(day)}`, method });
    }));
    s.budgets = { overall: 40000, categories: { Food: 6000, Shopping: 4000, Transportation: 2000, Education: 3000, Entertainment: 2000, Healthcare: 2000, Bills: 2000, Rent: 8000, Other: 2000 } };
    s.goals = [
        { id: uid(), name: 'Buy a Laptop', target: 80000, saved: 22000, date: `${monthOffset(6)}-28` },
        { id: uid(), name: 'Emergency Fund', target: 50000, saved: 15000, date: `${monthOffset(12)}-28` },
        { id: uid(), name: 'College Fees', target: 30000, saved: 5000, date: `${monthOffset(4)}-28` },
        { id: uid(), name: 'Travel', target: 40000, saved: 9000, date: `${monthOffset(8)}-28` },
    ];
    return s;
}

function load() {
    try {
        const saved = JSON.parse(localStorage.getItem(KEY));
        if (saved && Array.isArray(saved.transactions)) return { ...defaultState(), ...saved };
    } catch (e) { /* fall through to sample data */ }
    const fresh = sampleState();
    save(fresh);
    return fresh;
}

function save(s = state) {
    try { localStorage.setItem(KEY, JSON.stringify(s)); }
    catch (e) { toast('Could not save data. Storage may be unavailable.', 'err'); }
}

let state = load();
const charts = {};

// Save, then refresh every view
function commit(msg) {
    save();
    refreshAll();
    if (msg) toast(msg);
}

/* ---------- Calculations ---------- */
const sum = (list, type) => list.reduce((a, t) => (t.type === type ? a + t.amount : a), 0);
const inMonth = key => state.transactions.filter(t => t.date.startsWith(key));
const stats = list => { const income = sum(list, 'income'), expense = sum(list, 'expense'); return { income, expense, net: income - expense }; };
const expenseByCategory = list => list.reduce((m, t) => { if (t.type === 'expense') m[t.category] = (m[t.category] || 0) + t.amount; return m; }, {});
const savedTotal = () => state.goals.reduce((a, g) => a + g.saved, 0);
const findGoal = id => state.goals.find(g => g.id === id);

/* ---------- Charts (Chart.js) ---------- */
// Create a chart once, then only swap its data on later refreshes
function upsert(name, canvasId, config) {
    if (typeof Chart === 'undefined') return;
    if (charts[name]) { charts[name].data = config.data; charts[name].update(); }
    else charts[name] = new Chart($('#' + canvasId), config);
}
const baseOpts = () => ({
    responsive: true, maintainAspectRatio: false,
    plugins: { legend: { labels: { usePointStyle: true } } },
    scales: { y: { beginAtZero: true, grid: { color: 'rgba(138,151,173,.12)' } }, x: { grid: { display: false } } },
});

function renderMonthlyChart() {
    const keys = [-5, -4, -3, -2, -1, 0].map(monthOffset);
    upsert('monthly', 'chart-monthly', {
        type: 'bar',
        data: {
            labels: keys.map(shortLabel),
            datasets: [
                { label: 'Income', data: keys.map(k => sum(inMonth(k), 'income')), backgroundColor: '#22c55e', borderRadius: 6 },
                { label: 'Expenses', data: keys.map(k => sum(inMonth(k), 'expense')), backgroundColor: '#ef4444', borderRadius: 6 },
            ],
        },
        options: baseOpts(),
    });
}

function renderPieChart() {
    const m = expenseByCategory(inMonth(todayKey()));
    const labels = Object.keys(m);
    upsert('pie', 'chart-pie', {
        type: 'pie',
        data: {
            labels: labels.length ? labels : ['No expenses yet'],
            datasets: [{ data: labels.length ? Object.values(m) : [1], backgroundColor: labels.length ? labels.map((_, i) => PALETTE[i % PALETTE.length]) : ['#334155'], borderWidth: 0 }],
        },
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'right' } } },
    });
}

/* ---------- Dashboard ---------- */
const rowHTML = t => `<div class="row">
  <div><strong>${esc(t.title)}</strong><div class="muted">${esc(t.category)} · ${t.date}</div></div>
  <div class="${t.type === 'income' ? 'pos' : 'neg'}">${t.type === 'income' ? '+' : '−'}${money(t.amount)}</div></div>`;

// Progress bar with a warning at 80% and an alert over 100%
function progressHTML(label, spent, budget) {
    const pct = budget > 0 ? (spent / budget) * 100 : 0;
    const cls = pct >= 100 ? 'danger' : pct >= 80 ? 'warn' : '';
    const note = !budget ? 'No budget set'
        : pct >= 100 ? `Exceeded by ${money(spent - budget)}`
            : pct >= 80 ? `${pct.toFixed(0)}% used. Approaching the limit.`
                : `${money(budget - spent)} remaining`;
    return `<div style="margin-bottom:14px">
    <div class="row flat"><span>${esc(label)}</span><span class="muted">${money(spent)} / ${budget ? money(budget) : '—'}</span></div>
    <div class="progress ${cls}"><span style="width:${Math.min(pct, 100)}%"></span></div>
    <div class="muted">${note}</div></div>`;
}

function healthText(cur, budget, spent) {
    if (!cur.income) return 'Add income for this month to see your financial health.';
    const rate = (cur.net / cur.income) * 100;
    const verdict = rate >= 20 ? 'Strong' : rate >= 10 ? 'Fair' : 'Needs attention';
    const budgetMsg = !budget ? 'Set a monthly budget to track spending.'
        : spent >= budget ? 'You have exceeded your monthly budget.'
            : spent >= budget * 0.8 ? 'Spending has crossed 80% of your budget.'
                : 'Spending is within budget.';
    return `Savings rate ${rate.toFixed(0)}%, <strong>${verdict}</strong>. ${budgetMsg}`;
}

function renderDashboard() {
    const all = stats(state.transactions);
    const cur = stats(inMonth(todayKey()));
    const budget = state.budgets.overall;
    const spent = cur.expense;

    set('s-balance', money(all.net));
    $('#s-balance').className = 'stat-value ' + (all.net >= 0 ? 'pos' : 'neg');
    set('s-income', money(all.income));
    set('s-expense', money(all.expense));
    set('s-savings', money(savedTotal()));
    set('s-budget', budget ? money(budget) : 'Not set');
    set('s-rate', cur.income ? ((cur.net / cur.income) * 100).toFixed(1) + '%' : '—');

    renderMonthlyChart();
    renderPieChart();

    const recent = [...state.transactions].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5);
    $('#recent').innerHTML = recent.length ? recent.map(rowHTML).join('') : '<div class="empty">No transactions yet. Add your first one.</div>';
    $('#dash-budget').innerHTML = progressHTML('Monthly spending', spent, budget);
    $('#health').innerHTML = healthText(cur, budget, spent);
}

/* ---------- Transaction lists (Transactions, Income, Expenses) ---------- */
function listTemplate(cats) {
    return `<div class="card">
    <div class="filters">
      <input type="search" class="f-search" placeholder="Search title or category" aria-label="Search">
      <select class="f-cat" aria-label="Category"><option value="">All categories</option>${cats.map(c => `<option>${c}</option>`).join('')}</select>
      <input type="date" class="f-from" title="From date" aria-label="From date">
      <input type="date" class="f-to" title="To date" aria-label="To date">
      <select class="f-sort" aria-label="Sort">
        <option value="date-desc">Newest first</option><option value="date-asc">Oldest first</option>
        <option value="amount-desc">Amount: high to low</option><option value="amount-asc">Amount: low to high</option>
      </select>
    </div>
    <div class="table-wrap"><table>
      <thead><tr><th>ID</th><th>Description</th><th>Category</th><th>Type</th><th>Method</th><th>Date</th><th class="r">Amount</th><th class="r">Actions</th></tr></thead>
      <tbody class="tx-body"></tbody>
    </table></div>
    <p class="muted tx-summary" style="margin-top:12px"></p>
  </div>`;
}

const rowTable = t => `<tr>
  <td>#${t.id.slice(-6)}</td><td>${esc(t.title)}</td><td>${esc(t.category)}</td>
  <td><span class="badge ${t.type}">${t.type === 'income' ? 'Income' : 'Expense'}</span></td>
  <td>${esc(t.method)}</td><td>${t.date}</td>
  <td class="r ${t.type === 'income' ? 'pos' : 'neg'}">${money(t.amount)}</td>
  <td class="r"><div class="actions" style="justify-content:flex-end">
    <button class="btn ghost sm" data-action="edit" data-id="${t.id}">Edit</button>
    <button class="btn danger sm" data-action="delete" data-id="${t.id}">Delete</button>
  </div></td></tr>`;

// Re-render one list using its own filter controls (search, category, dates, sort)
function renderList(box) {
    const scope = box.dataset.scope;
    const q = sel => box.querySelector(sel);
    const search = q('.f-search').value.trim().toLowerCase();
    const cat = q('.f-cat').value, from = q('.f-from').value, to = q('.f-to').value, sort = q('.f-sort').value;

    const list = state.transactions.filter(t =>
        (scope === 'all' || t.type === scope)
        && (!search || (t.title + ' ' + t.category).toLowerCase().includes(search))
        && (!cat || t.category === cat)
        && (!from || t.date >= from) && (!to || t.date <= to));

    const cmp = {
        'date-desc': (a, b) => b.date.localeCompare(a.date), 'date-asc': (a, b) => a.date.localeCompare(b.date),
        'amount-desc': (a, b) => b.amount - a.amount, 'amount-asc': (a, b) => a.amount - b.amount,
    }[sort];
    list.sort(cmp);

    const shown = list.slice(0, 50); // display limit keeps long histories fast
    q('.tx-body').innerHTML = shown.length ? shown.map(rowTable).join('')
        : `<tr><td colspan="8" class="empty">${state.transactions.length ? 'No transactions match these filters.' : 'No transactions yet. Click “+ Add transaction” to start.'}</td></tr>`;

    const tot = stats(list);
    q('.tx-summary').textContent = `${list.length} transaction(s) · Income ${money(tot.income)} · Expenses ${money(tot.expense)}${list.length > 50 ? ' · showing first 50' : ''}`;
}

function renderLists() { $$('[data-scope]').forEach(renderList); }

/* ---------- Transaction modal (add / edit) ---------- */
function fillTxCategories(selected) {
    const f = $('#tx-form');
    f.elements.category.innerHTML = CATS[f.elements.type.value].map(c => `<option ${c === selected ? 'selected' : ''}>${c}</option>`).join('');
}

function openTxModal(tx = null, defaultType = 'expense') {
    const f = $('#tx-form');
    f.reset();
    $('#modal-title').textContent = tx ? 'Edit transaction' : 'Add transaction';
    f.elements.id.value = tx ? tx.id : '';
    f.elements.type.value = tx ? tx.type : defaultType;
    f.elements.amount.value = tx ? tx.amount : '';
    f.elements.date.value = tx ? tx.date : dateStr(new Date());
    f.elements.title.value = tx ? tx.title : '';
    f.elements.method.innerHTML = METHODS.map(m => `<option ${tx && tx.method === m ? 'selected' : ''}>${m}</option>`).join('');
    fillTxCategories(tx ? tx.category : null);
    $('#tx-modal').classList.add('open');
    f.elements.title.focus();
}

function closeModal() { $('#tx-modal').classList.remove('open'); }

// Warn when this month's spending passes 80% or 100% of the overall budget
function checkBudgetAlert() {
    const b = state.budgets.overall;
    if (!b) return;
    const pct = (sum(inMonth(todayKey()), 'expense') / b) * 100;
    if (pct >= 100) toast('Monthly budget exceeded!', 'err');
    else if (pct >= 80) toast(`You have used ${pct.toFixed(0)}% of your monthly budget.`);
}

function saveTransaction(e) {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(e.target));
    const amount = parseFloat(d.amount);
    if (!d.title.trim()) return toast('Description is required.', 'err');
    if (!(amount > 0)) return toast('Amount must be greater than 0.', 'err');
    if (!d.date) return toast('Please choose a date.', 'err');
    if (!CATS[d.type].includes(d.category)) return toast('Choose a valid category.', 'err');

    const tx = { id: d.id || uid(), type: d.type, category: d.category, title: d.title.trim(), amount: Math.round(amount * 100) / 100, date: d.date, method: d.method };
    const idx = state.transactions.findIndex(t => t.id === tx.id);
    if (idx >= 0) state.transactions[idx] = tx; else state.transactions.push(tx);
    closeModal();
    commit(idx >= 0 ? 'Transaction updated.' : 'Transaction added.');
    if (tx.type === 'expense') checkBudgetAlert();
}

/* ---------- Budgets ---------- */
function renderBudgetInputs() {
    const c = state.budgets.categories;
    $('#budget-inputs').innerHTML =
        `<label>Overall monthly budget<input type="number" min="0" step="100" data-b="overall" value="${state.budgets.overall || ''}"></label>` +
        CATS.expense.map(cat => `<label>${cat}<input type="number" min="0" step="100" data-b="${cat}" value="${c[cat] || ''}"></label>`).join('');
}

function renderBudgets() {
    const cur = inMonth(todayKey());
    const exp = expenseByCategory(cur);
    $('#budget-overall').innerHTML = progressHTML('Overall spending', sum(cur, 'expense'), state.budgets.overall);
    $('#budget-cats').innerHTML = CATS.expense.map(c => progressHTML(c, exp[c] || 0, state.budgets.categories[c] || 0)).join('');
}

function saveBudgets() {
    $$('#budget-inputs input').forEach(i => {
        const v = Math.max(0, parseFloat(i.value) || 0);
        if (i.dataset.b === 'overall') state.budgets.overall = v;
        else state.budgets.categories[i.dataset.b] = v;
    });
    commit('Budgets updated.');
}

/* ---------- Savings goals ---------- */
function renderGoals() {
    const el = $('#goal-list');
    if (!state.goals.length) { el.innerHTML = '<div class="card empty">No savings goals yet. Create one above.</div>'; return; }
    el.innerHTML = state.goals.map(g => {
        const pct = g.target > 0 ? Math.min((g.saved / g.target) * 100, 100) : 0;
        const remaining = Math.max(g.target - g.saved, 0);
        return `<div class="card">
      <div class="row flat"><strong>${esc(g.name)}</strong><span class="muted">Due ${g.date}</span></div>
      <div class="progress"><span style="width:${pct}%"></span></div>
      <div class="row flat"><span>${money(g.saved)} of ${money(g.target)}</span><span>${pct.toFixed(0)}%</span></div>
      <div class="muted" style="margin:6px 0 12px">${remaining ? money(remaining) + ' remaining' : 'Goal reached!'}</div>
      <div class="actions">
        <button class="btn sm" data-action="goal-add" data-id="${g.id}">+ Add money</button>
        <button class="btn ghost sm" data-action="goal-edit" data-id="${g.id}">Edit</button>
        <button class="btn danger sm" data-action="goal-del" data-id="${g.id}">Delete</button>
      </div></div>`;
    }).join('');
}

function addGoal(e) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    const target = parseFloat(f.gtarget), saved = parseFloat(f.gsaved) || 0;
    if (!f.gname.trim() || !(target > 0) || saved < 0 || !f.gdate) return toast('Fill in all goal fields with valid values.', 'err');
    state.goals.push({ id: uid(), name: f.gname.trim(), target, saved, date: f.gdate });
    e.target.reset();
    e.target.elements.gsaved.value = 0;
    commit('Savings goal created.');
}

function editGoal(g) {
    const name = prompt('Goal name', g.name);
    if (name === null) return;
    const target = parseFloat(prompt('Target amount', g.target));
    const date = prompt('Target date (YYYY-MM-DD)', g.date);
    if (!name.trim() || !(target > 0) || !date) return toast('Invalid goal values.', 'err');
    Object.assign(g, { name: name.trim(), target, date });
    commit('Goal updated.');
}

function addMoneyToGoal(g) {
    const v = parseFloat(prompt(`Add money to "${g.name}" (in ${state.currency}):`));
    if (!(v > 0)) return toast('Enter a positive amount.', 'err');
    g.saved += v;
    commit('Money added to goal.');
}

/* ---------- Reports & analytics ---------- */
function reportMonth() { return `${$('#rep-year').value}-${pad(+$('#rep-month').value + 1)}`; }

function renderReports() {
    const key = reportMonth();
    const list = inMonth(key);
    const s = stats(list);
    const exp = expenseByCategory(list);
    const top = Object.entries(exp).sort((a, b) => b[1] - a[1])[0];

    set('r-income', money(s.income));
    set('r-expense', money(s.expense));
    set('r-net', money(s.net));
    $('#r-net').className = 'stat-value ' + (s.net >= 0 ? 'pos' : 'neg');
    set('r-top', top ? `${top[0]} (${money(top[1])})` : 'No expenses');
    const rate = s.income ? (s.net / s.income) * 100 : 0;
    $('#r-summary').textContent = list.length
        ? `${monthName(key)}: ${list.length} transactions, savings rate ${rate.toFixed(1)}%.`
        : `No transactions recorded for ${monthName(key)}.`;

    const cats = Object.keys(exp);
    upsert('cat', 'chart-cat', {
        type: 'bar',
        data: { labels: cats.length ? cats : ['None'], datasets: [{ label: 'Spent', data: cats.length ? Object.values(exp) : [0], backgroundColor: '#ef4444', borderRadius: 6 }] },
        options: { ...baseOpts(), indexAxis: 'y', plugins: { legend: { display: false } } },
    });

    const keys = [-5, -4, -3, -2, -1, 0].map(o => shiftMonth(key, o));
    const inc = keys.map(k => sum(inMonth(k), 'income'));
    const ex = keys.map(k => sum(inMonth(k), 'expense'));
    upsert('trend', 'chart-trend', {
        type: 'line',
        data: {
            labels: keys.map(shortLabel),
            datasets: [
                { label: 'Income', data: inc, borderColor: '#3b82f6', tension: .35 },
                { label: 'Expenses', data: ex, borderColor: '#ef4444', tension: .35 },
                { label: 'Net savings', data: inc.map((v, i) => v - ex[i]), borderColor: '#10b981', backgroundColor: 'rgba(16,185,129,.15)', fill: true, tension: .35 },
            ],
        },
        options: baseOpts(),
    });
}

/* ---------- CSV, JSON backup, download ---------- */
function toCSV(list) {
    const head = ['ID', 'Title', 'Category', 'Type', 'Amount', 'Date', 'Payment Method'];
    const rows = list.map(t => [t.id, t.title, t.category, t.type, t.amount, t.date, t.method]
        .map(v => `"${String(v).replace(/"/g, '""')}"`).join(','));
    return [head.join(','), ...rows].join('\n');
}

function download(name, text, type = 'text/plain') {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function importBackup(file) {
    file.text().then(text => {
        const data = JSON.parse(text);
        if (!Array.isArray(data.transactions)) throw new Error('not a FinTrack backup');
        data.transactions = data.transactions.filter(t => t && (t.type === 'income' || t.type === 'expense') && t.amount > 0 && t.date);
        state = { ...defaultState(), ...data };
        commit('Backup restored.');
        initCurrency();
        applyTheme();
    }).catch(err => toast('Import failed: ' + err.message, 'err'));
}

/* ---------- Settings & theme ---------- */
function applyTheme() { document.documentElement.dataset.theme = state.theme; }

function initCurrency() {
    $('#currency').innerHTML = Object.keys(LOCALES).map(c => `<option ${c === state.currency ? 'selected' : ''}>${c}</option>`).join('');
}

function resetAll() {
    if (!confirm('Reset ALL data? Transactions, budgets and goals will be deleted permanently.')) return;
    state = defaultState();
    initCurrency();
    commit('All data has been reset.');
}

/* ---------- Refresh & navigation ---------- */
function refreshAll() {
    renderDashboard();
    renderLists();
    renderBudgets();
    renderGoals();
    renderReports();
}

let activePage = 'dashboard';
function showPage(name) {
    if (!PAGE_TITLES[name]) name = 'dashboard';
    activePage = name;
    $$('.nav-link').forEach(a => a.classList.toggle('active', a.dataset.page === name));
    $$('.page').forEach(p => p.classList.toggle('active', p.id === 'page-' + name));
    set('page-title', PAGE_TITLES[name]);
    if (name === 'budgets') renderBudgetInputs();
    refreshAll();
}

// One click handler for every button, using data-action attributes
function onClick(e) {
    if (e.target.id === 'tx-modal') return closeModal();
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const id = btn.dataset.id;
    switch (btn.dataset.action) {
        case 'add': return openTxModal(null, activePage === 'income' ? 'income' : 'expense');
        case 'close-modal': return closeModal();
        case 'edit': { const t = state.transactions.find(x => x.id === id); if (t) openTxModal(t, t.type); return; }
        case 'delete': {
            const t = state.transactions.find(x => x.id === id);
            if (t && confirm(`Delete "${t.title}"? This cannot be undone.`)) {
                state.transactions = state.transactions.filter(x => x.id !== id);
                commit('Transaction deleted.');
            }
            return;
        }
        case 'goal-add': return addMoneyToGoal(findGoal(id));
        case 'goal-edit': return editGoal(findGoal(id));
        case 'goal-del': {
            const g = findGoal(id);
            if (g && confirm(`Delete goal "${g.name}"?`)) { state.goals = state.goals.filter(x => x.id !== id); commit('Goal deleted.'); }
            return;
        }
        case 'save-budgets': return saveBudgets();
        case 'csv-report': return download(`fintrack-${reportMonth()}.csv`, toCSV(inMonth(reportMonth())), 'text/csv');
        case 'print': return window.print();
        case 'export-csv': return download('fintrack-transactions.csv', toCSV(state.transactions), 'text/csv');
        case 'export-json': return download('fintrack-backup.json', JSON.stringify(state, null, 2), 'application/json');
        case 'import': return $('#import-file').click();
        case 'reset': return resetAll();
        case 'toggle-theme':
            state.theme = state.theme === 'dark' ? 'light' : 'dark';
            applyTheme();
            return save();
    }
}

/* ---------- Toasts ---------- */
function toast(msg, kind = '') {
    const el = document.createElement('div');
    el.className = 'toast' + (kind === 'err' ? ' err' : '');
    el.textContent = msg;
    $('#toasts').appendChild(el);
    setTimeout(() => el.remove(), 3200);
}

/* ---------- Init ---------- */
function init() {
    if (typeof Chart !== 'undefined') {
        Chart.defaults.color = '#8a97ad';
        Chart.defaults.borderColor = 'rgba(138,151,173,.15)';
    }
    applyTheme();
    initCurrency();

    // Build each list page and its filter options
    $$('[data-scope]').forEach(box => {
        const cats = box.dataset.scope === 'all' ? [...CATS.income, ...CATS.expense] : CATS[box.dataset.scope];
        box.innerHTML = listTemplate(cats);
    });

    // Report month/year pickers
    const now = new Date();
    $('#rep-month').innerHTML = Array.from({ length: 12 }, (_, i) =>
        `<option value="${i}" ${i === now.getMonth() ? 'selected' : ''}>${new Date(2000, i, 1).toLocaleString('en', { month: 'long' })}</option>`).join('');
    $('#rep-year').innerHTML = [-2, -1, 0, 1].map(o => now.getFullYear() + o)
        .map(y => `<option ${y === now.getFullYear() ? 'selected' : ''}>${y}</option>`).join('');

    // Events
    document.addEventListener('click', onClick);
    document.addEventListener('input', e => { const box = e.target.closest('[data-scope]'); if (box) renderList(box); });
    document.addEventListener('change', e => { const box = e.target.closest('[data-scope]'); if (box) renderList(box); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });
    $$('.nav-link').forEach(a => a.addEventListener('click', e => { e.preventDefault(); showPage(a.dataset.page); history.replaceState(null, '', '#' + a.dataset.page); }));
    $('#tx-form').addEventListener('submit', saveTransaction);
    $('#tx-form').elements.type.addEventListener('change', () => fillTxCategories());
    $('#goal-form').addEventListener('submit', addGoal);
    $('#currency').addEventListener('change', e => { state.currency = e.target.value; commit('Currency changed to ' + state.currency + '.'); });
    $('#import-file').addEventListener('change', e => { if (e.target.files[0]) importBackup(e.target.files[0]); e.target.value = ''; });
    $('#rep-month').addEventListener('change', renderReports);
    $('#rep-year').addEventListener('change', renderReports);

    // Open the page from the URL hash if one is given
    showPage(location.hash.slice(1) || 'dashboard');
}

init();