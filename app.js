import {
  DEFAULT_CATEGORIES,
  INCOME_CATEGORIES,
  getCurrentMonthPrefix,
  shiftMonth,
  getDaysLeftInMonth,
  getElapsedDaysInMonth,
  generateInitialsAvatar
} from './data.js';

const USER_TOKEN_KEY = 'sakucatat_auth_token_v2';
const ADMIN_TOKEN_KEY = 'sakucatat_admin_token_v2';

class SakuCatatStore {
  constructor() {
    this.listeners = [];
    this.state = this.getEmptyState();
  }

  getEmptyState() {
    return {
      isAuthenticated: false,
      authToken: localStorage.getItem(USER_TOKEN_KEY) || null,
      adminToken: sessionStorage.getItem(ADMIN_TOKEN_KEY) || null,
      isAdminAuthenticated: Boolean(sessionStorage.getItem(ADMIN_TOKEN_KEY)),
      currentView: 'view-sambutan',
      selectedMonth: getCurrentMonthPrefix(),
      insightScope: 'semua', // 'semua' | 'pribadi' | 'usaha'
      user: null,
      categories: JSON.parse(JSON.stringify(DEFAULT_CATEGORIES)),
      transactions: [],
      adminUsers: [],
      adminMetrics: {
        totalUsers: 0,
        active7Days: 0,
        newUsersMonth: 0,
        recordedTransactions: 0,
        deviceShare: { mobile: 100, desktop: 0 }
      },
      pendingRegistration: null
    };
  }

  subscribe(listener) {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter(l => l !== listener);
    };
  }

  notify() {
    this.listeners.forEach(fn => fn(this.state));
  }

  async api(path, options = {}, useAdminToken = false) {
    const token = useAdminToken ? this.state.adminToken : this.state.authToken;
    const headers = {
      'Content-Type': 'application/json',
      ...(options.headers || {})
    };
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    const res = await fetch(path, {
      ...options,
      headers
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || `Request gagal (${res.status})`);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  async init() {
    if (this.state.authToken) {
      try {
        const data = await this.api('/api/me');
        this.applyAuthenticatedPayload(data, this.state.authToken);
        return { authenticated: true, user: this.state.user };
      } catch (err) {
        // Hanya keluar otomatis kalau sesi memang ditolak server.
        // Kalau cuma koneksi putus, token tetap disimpan.
        if (err.status === 401 || err.status === 403 || err.status === 404) {
          this.clearUserSession();
        }
      }
    }
    return { authenticated: false };
  }

  applyAuthenticatedPayload(data, token) {
    if (token) {
      this.state.authToken = token;
      localStorage.setItem(USER_TOKEN_KEY, token);
    }
    this.state.isAuthenticated = true;
    this.state.user = data.user;
    this.state.categories = data.categories || JSON.parse(JSON.stringify(DEFAULT_CATEGORIES));
    this.state.transactions = data.transactions || [];
    this.state.pendingRegistration = null;
    this.syncDarkModeDOM();
    this.notify();
  }

  clearUserSession() {
    localStorage.removeItem(USER_TOKEN_KEY);
    this.state.authToken = null;
    this.state.isAuthenticated = false;
    this.state.user = null;
    this.state.categories = JSON.parse(JSON.stringify(DEFAULT_CATEGORIES));
    this.state.transactions = [];
    this.state.pendingRegistration = null;
    document.documentElement.classList.remove('dark');
    this.notify();
  }

  syncDarkModeDOM() {
    if (this.state.user?.settings?.darkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }

  // ================================
  // AUTH ACTIONS
  // ================================
  setPendingRegistration(info) {
    this.state.pendingRegistration = info;
  }

  async registerAccount(payload) {
    const data = await this.api('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        ...payload,
        clientType: this.detectClientType()
      })
    });
    this.applyAuthenticatedPayload(data, data.token);
    return data;
  }

  async loginAccount(identifier, pin) {
    const data = await this.api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier, pin })
    });
    this.applyAuthenticatedPayload(data, data.token);
    return data;
  }

  async verifyPin(pin) {
    return this.api('/api/auth/verify-pin', {
      method: 'POST',
      body: JSON.stringify({ pin })
    });
  }

  logoutAccount() {
    this.clearUserSession();
  }

  detectClientType() {
    const ua = navigator.userAgent || '';
    if (/Android/i.test(ua)) return 'Android Browser / PWA';
    if (/iPhone|iPad|iPod/i.test(ua)) return 'iOS Safari / PWA';
    return 'Web Browser Client';
  }

  // ================================
  // USER DATA & CALCULATIONS
  // ================================
  getCategory(id) {
    const all = [...this.state.categories, ...INCOME_CATEGORIES];
    return (
      all.find(c => c.id === id) || {
        id: 'lainnya',
        name: 'Lainnya',
        icon: 'more_horiz',
        color: '#6B7280',
        bg: '#F3F4F6',
        limit: 50000
      }
    );
  }

  getCalculations(scopeOverride = null, monthOverride = null) {
    const { transactions, categories, user, selectedMonth, insightScope } = this.state;
    const month = monthOverride || selectedMonth;
    const prevMonth = shiftMonth(month, -1);
    const scope = scopeOverride || insightScope || 'semua';

    // All-time wallet balance calculation
    let allTimeIncome = 0;
    let allTimeExpense = 0;
    let cashDelta = 0;
    let digitalDelta = 0;

    transactions.forEach(t => {
      const amt = Number(t.amount) || 0;
      if (t.type === 'income') {
        allTimeIncome += amt;
        if (t.wallet === 'digital') digitalDelta += amt;
        else cashDelta += amt;
      } else {
        allTimeExpense += amt;
        if (t.wallet === 'digital') digitalDelta -= amt;
        else cashDelta -= amt;
      }
    });

    const initialCash = Number(user?.wallets?.cash || 0);
    const initialDigital = Number(user?.wallets?.digital || 0);
    const cashBalance = initialCash + cashDelta;
    const digitalBalance = initialDigital + digitalDelta;
    const totalSaldo = initialCash + initialDigital + allTimeIncome - allTimeExpense;

    // Monthly filtered transactions (and optional scope filter)
    const monthTxs = transactions.filter(t => {
      if (!String(t.date || '').startsWith(month)) return false;
      if (scope !== 'semua' && t.account !== scope) return false;
      return true;
    });

    const prevMonthTxs = transactions.filter(t => {
      if (!String(t.date || '').startsWith(prevMonth)) return false;
      if (scope !== 'semua' && t.account !== scope) return false;
      return true;
    });

    let totalIncome = 0;
    let totalExpense = 0;
    let personalExpense = 0;
    let businessExpense = 0;

    const categorySpending = {};
    const prevCategorySpending = {};
    categories.forEach(cat => {
      categorySpending[cat.id] = 0;
      prevCategorySpending[cat.id] = 0;
    });

    monthTxs.forEach(t => {
      const amt = Number(t.amount) || 0;
      if (t.type === 'income') {
        totalIncome += amt;
      } else {
        totalExpense += amt;
        if (t.account === 'usaha') businessExpense += amt;
        else personalExpense += amt;

        if (categorySpending[t.category] !== undefined) {
          categorySpending[t.category] += amt;
        } else {
          categorySpending['lainnya'] = (categorySpending['lainnya'] || 0) + amt;
        }
      }
    });

    prevMonthTxs.forEach(t => {
      if (t.type !== 'income') {
        const amt = Number(t.amount) || 0;
        if (prevCategorySpending[t.category] !== undefined) {
          prevCategorySpending[t.category] += amt;
        } else {
          prevCategorySpending['lainnya'] = (prevCategorySpending['lainnya'] || 0) + amt;
        }
      }
    });

    const totalBudgetLimit = categories.reduce((acc, c) => acc + (Number(c.limit) || 0), 0);
    const budgetPercentageUsed = totalBudgetLimit > 0
      ? Math.min(100, (totalExpense / totalBudgetLimit) * 100)
      : 0;
    const remainingBudget = Math.max(0, totalBudgetLimit - totalExpense);
    const daysLeft = getDaysLeftInMonth(month);
    const elapsedDays = getElapsedDaysInMonth(month);
    const safeDailySpend = daysLeft > 0 ? Math.floor(remainingBudget / daysLeft) : 0;

    let topCategory = null;
    let maxSpent = 0;
    categories.forEach(cat => {
      const spent = categorySpending[cat.id] || 0;
      if (spent > maxSpent) {
        maxSpent = spent;
        topCategory = { ...cat, spent };
      }
    });

    // Financial wellness calculation
    let savingsRatio = 0;
    let healthScore = 100;
    if (totalIncome > 0) {
      savingsRatio = Math.max(0, Math.round(((totalIncome - totalExpense) / totalIncome) * 100));
      healthScore = Math.min(100, Math.max(30, Math.round(50 + savingsRatio * 0.5)));
    } else if (totalExpense > 0 && totalBudgetLimit > 0) {
      const budgetRemainingRatio = Math.max(0, (remainingBudget / totalBudgetLimit) * 100);
      savingsRatio = Math.round(budgetRemainingRatio);
      healthScore = Math.min(100, Math.max(35, Math.round(budgetRemainingRatio)));
    }

    return {
      month,
      prevMonth,
      scope,
      totalSaldo,
      cashBalance,
      digitalBalance,
      totalIncome,
      totalExpense,
      personalExpense,
      businessExpense,
      totalBudgetLimit,
      budgetPercentageUsed,
      remainingBudget,
      safeDailySpend,
      daysLeft,
      elapsedDays,
      categorySpending,
      prevCategorySpending,
      topCategory,
      savingsRatio,
      healthScore
    };
  }

  // ================================
  // USER MUTATIONS (SYNCED TO API)
  // ================================
  async addTransaction(data) {
    const res = await this.api('/api/transactions', {
      method: 'POST',
      body: JSON.stringify(data)
    });
    this.state.transactions.unshift(res.transaction);
    this.notify();
    return res.transaction;
  }

  async deleteTransaction(id) {
    const res = await this.api(`/api/transactions/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    });
    this.state.transactions = this.state.transactions.filter(t => t.id !== id);
    this.notify();
    return res.deleted;
  }

  async resetUserTransactions() {
    await this.api('/api/transactions', { method: 'DELETE' });
    this.state.transactions = [];
    this.notify();
  }

  async setInitialBalance(cash, digital) {
    const res = await this.api('/api/user/wallets', {
      method: 'PUT',
      body: JSON.stringify({ cash: Number(cash), digital: Number(digital) })
    });
    if (this.state.user) {
      this.state.user.wallets = res.wallets;
    }
    this.notify();
    return res.wallets;
  }

  async updateProfile(profile) {
    const res = await this.api('/api/user/profile', {
      method: 'PATCH',
      body: JSON.stringify(profile)
    });
    this.state.user = res.user;
    this.notify();
    return res.user;
  }

  async updateSettings(partial) {
    const res = await this.api('/api/user/settings', {
      method: 'PATCH',
      body: JSON.stringify(partial)
    });
    if (this.state.user) {
      this.state.user.settings = res.settings;
      this.syncDarkModeDOM();
    }
    this.notify();
    return res.settings;
  }

  async changePin(oldPin, newPin) {
    await this.api('/api/user/change-pin', {
      method: 'POST',
      body: JSON.stringify({ oldPin, newPin })
    });
    if (this.state.user) {
      this.state.user.pinStatus = 'Terverifikasi PIN';
      this.state.user.pinResetRequired = false;
    }
    this.notify();
  }

  async addCategory(catData) {
    const res = await this.api('/api/categories', {
      method: 'POST',
      body: JSON.stringify(catData)
    });
    this.state.categories.push(res.category);
    this.notify();
    return res.category;
  }

  async updateCategoryLimit(id, newLimit) {
    const res = await this.api(`/api/categories/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ limit: Number(newLimit) })
    });
    const cat = this.state.categories.find(c => c.id === id);
    if (cat) cat.limit = res.category.limit;
    this.notify();
    return res.category;
  }

  // ================================
  // CSV EXPORTS
  // ================================
  exportTransactionsCSV() {
    const headers = ['ID', 'Tanggal', 'Judul', 'Kategori', 'Tipe', 'Pos Akun', 'Dompet', 'Nominal (Rp)', 'Catatan'];
    const rows = this.state.transactions.map(t => [
      `"${t.id}"`,
      `"${t.date}"`,
      `"${String(t.title || '').replace(/"/g, '""')}"`,
      `"${(this.getCategory(t.category)?.name || t.category).replace(/"/g, '""')}"`,
      `"${t.type === 'income' ? 'Pemasukan' : 'Pengeluaran'}"`,
      `"${t.account}"`,
      `"${t.wallet === 'cash' ? 'Dompet Tunai' : 'Rekening/E-Wallet'}"`,
      t.amount,
      `"${String(t.note || '').replace(/"/g, '""')}"`
    ]);

    const csvContent = '\uFEFF' + [headers.join(','), ...rows.map(r => r.join(','))].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const uname = this.state.user?.username || 'user';
    a.href = url;
    a.download = `SakuCatat_${uname}_${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  exportAdminUsersCSV() {
    const headers = ['ID Klien', 'Nama Pengguna', 'Username', 'Email Pemulihan', 'Tgl Pendaftaran', 'Status', 'Verifikasi PIN', 'Perangkat', 'Jumlah Transaksi'];
    const rows = this.state.adminUsers.map(u => [
      `"${u.id}"`,
      `"${u.name}"`,
      `"${u.username}"`,
      `"${u.email}"`,
      `"${u.registeredAt}"`,
      `"${u.status}"`,
      `"${u.pinStatus}"`,
      `"${u.clientType}"`,
      u.transactionCount || 0
    ]);

    const csvContent = '\uFEFF' + [headers.join(','), ...rows.map(r => r.join(','))].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `SakuCatat_Metadata_Pengguna_${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  // ================================
  // ADMIN API ACTIONS
  // ================================
  async adminLogin(email, password) {
    const res = await this.api('/api/admin/login', {
      method: 'POST',
      body: JSON.stringify({ email, password })
    });
    this.state.adminToken = res.token;
    this.state.isAdminAuthenticated = true;
    sessionStorage.setItem(ADMIN_TOKEN_KEY, res.token);
    await this.fetchAdminDashboard();
    return res;
  }

  adminLogout() {
    sessionStorage.removeItem(ADMIN_TOKEN_KEY);
    this.state.adminToken = null;
    this.state.isAdminAuthenticated = false;
    this.state.adminUsers = [];
    this.notify();
  }

  async fetchAdminDashboard() {
    const res = await this.api('/api/admin/dashboard', {}, true);
    this.state.adminMetrics = res.metrics;
    this.state.adminUsers = res.users;
    this.notify();
    return res;
  }

  async toggleAdminUserStatus(id) {
    const res = await this.api(`/api/admin/users/${encodeURIComponent(id)}/toggle-status`, { method: 'POST' }, true);
    const idx = this.state.adminUsers.findIndex(u => u.id === id);
    if (idx !== -1) this.state.adminUsers[idx] = res.user;
    this.notify();
    return res.user;
  }

  async resetAdminUserPin(id) {
    const res = await this.api(`/api/admin/users/${encodeURIComponent(id)}/reset-pin`, { method: 'POST' }, true);
    const idx = this.state.adminUsers.findIndex(u => u.id === id);
    if (idx !== -1) this.state.adminUsers[idx] = res.user;
    this.notify();
    return { ...res.user, tempPin: res.tempPin };
  }

  getAvatarFallback(name) {
    return generateInitialsAvatar(name);
  }
}

export const store = new SakuCatatStore();
window.store = store;
