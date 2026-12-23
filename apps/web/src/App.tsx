import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Activity, ArrowDownLeft, ArrowUpRight, BarChart3, CalendarDays,
  CreditCard, LayoutDashboard, LogOut, Plus, RefreshCw, ShieldCheck,
  Wallet, Pencil, Trash2, X, CircleHelp, Receipt, Menu,
} from 'lucide-react';

const API = (import.meta.env.VITE_API_URL || 'https://mybudget-api.prashanthportfolio.workers.dev') + '/api';

type Account = {
  id: string; name: string; type: string; currency: string;
  openingBalanceMinor: string; isActive: boolean;
};

type Category = {
  id: string; name: string; kind: 'INCOME' | 'EXPENSE';
};

type Transaction = {
  id: string; accountId: string; categoryId: string | null;
  type: 'INCOME' | 'EXPENSE'; amountMinor: string; currency: string;
  description?: string | null; merchant?: string | null;
  paymentMethod?: string | null; occurredAt: string;
  account?: { id: string; name: string };
  category?: { id: string; name: string } | null;
};

type Bill = {
  id: string; name: string; amountMinor: string; currency: string;
  dueDate: string; status: 'PENDING' | 'PAID' | 'OVERDUE' | 'CANCELLED';
  recurrenceRule?: string | null;
};

type AppSettings = {
  defaultCurrency: string;
  timezone: string;
  theme: 'dark' | 'light' | 'system';
  dateFormat: 'DD/MM/YYYY' | 'MM/DD/YYYY' | 'YYYY-MM-DD';
  notifications: {
    billReminders: boolean;
    paymentAlerts: boolean;
  };
  updatedAt?: string;
};

type Page =
  | 'Overview' | 'Transactions' | 'Accounts' | 'Budgets'
  | 'Purchases' | 'Savings' | 'Bills & subscriptions'
  | 'Analytics' | 'Settings';

async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API}${path}`, {
    ...options,
    credentials: 'include',
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers,
    },
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(
      data?.error?.message || data?.message || `Request failed (${response.status})`,
    );
  }

  return data as T;
}

const money = (minor: string | number, currency = 'INR') =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency,
    maximumFractionDigits: 2,
  }).format(Number(minor) / 100);

const localDate = (date = new Date()) => {
  const d = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return d.toISOString().slice(0, 10);
};

const dateAtNoon = (value: string) => {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day, 12).toISOString();
};

const navigation: { name: Page; icon: typeof Wallet }[] = [
  { name: 'Overview', icon: LayoutDashboard },
  { name: 'Transactions', icon: ArrowUpRight },
  { name: 'Accounts', icon: Wallet },
  { name: 'Budgets', icon: BarChart3 },
  { name: 'Purchases', icon: CreditCard },
  { name: 'Savings', icon: Activity },
  { name: 'Bills & subscriptions', icon: CalendarDays },
  { name: 'Analytics', icon: BarChart3 },
  { name: 'Settings', icon: ShieldCheck },
];

export default function App() {
  const [email, setEmail] = useState('');
  const [checking, setChecking] = useState(true);
  const [loginEmail, setLoginEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);

  const [active, setActive] = useState<Page>('Overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [bills, setBills] = useState<Bill[]>([]);

  const [loading, setLoading] = useState(false);
  const [pageError, setPageError] = useState('');
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const [transactionOpen, setTransactionOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [billOpen, setBillOpen] = useState(false);
  const [editingBill, setEditingBill] = useState<Bill | null>(null);
  const [editing, setEditing] = useState<Transaction | null>(null);

  const [search, setSearch] = useState('');
  const [filterType, setFilterType] = useState('ALL');

  const [txType, setTxType] = useState<'INCOME' | 'EXPENSE'>('EXPENSE');
  const [txAmount, setTxAmount] = useState('');
  const [txAccount, setTxAccount] = useState('');
  const [txCategory, setTxCategory] = useState('');
  const [txDescription, setTxDescription] = useState('');
  const [txMerchant, setTxMerchant] = useState('');
  const [txPayment, setTxPayment] = useState('');
  const [txDate, setTxDate] = useState(localDate());

  const [accountName, setAccountName] = useState('');
  const [accountType, setAccountType] = useState('BANK');
  const [openingBalance, setOpeningBalance] = useState('0');

  const [billName, setBillName] = useState('');
  const [billAmount, setBillAmount] = useState('');
  const [billDate, setBillDate] = useState(localDate());
  const [billRecurrence, setBillRecurrence] = useState('');

  const [payingBill, setPayingBill] = useState<Bill | null>(null);
  const [paymentAccount, setPaymentAccount] = useState('');
  const [paymentCategory, setPaymentCategory] = useState('');

  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [settingsLoading, setSettingsLoading] = useState(false);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [settingsError, setSettingsError] = useState('');
  const [settingsSuccess, setSettingsSuccess] = useState('');

  // Apply the selected theme, including the operating-system theme.
  useEffect(() => {
    const applyTheme = () => {
      const selectedTheme = settings?.theme || 'dark';
      const resolvedTheme =
        selectedTheme === 'system'
          ? (window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark')
          : selectedTheme;

      document.documentElement.setAttribute('data-theme', resolvedTheme);
    };

    applyTheme();

    if (settings?.theme !== 'system') return;

    const media = window.matchMedia('(prefers-color-scheme: light)');
    media.addEventListener('change', applyTheme);
    return () => media.removeEventListener('change', applyTheme);
  }, [settings?.theme]);

  const loadSettings = useCallback(async () => {
    setSettingsLoading(true);
    setSettingsError('');
    setSettingsSuccess('');

    try {
      const result = await api<{ settings: AppSettings }>('/settings');
      setSettings(result.settings);
    } catch (error) {
      setSettingsError(
        error instanceof Error ? error.message : 'Unable to load settings.',
      );
    } finally {
      setSettingsLoading(false);
    }
  }, []);

  const saveSettings = async (event: FormEvent) => {
    event.preventDefault();
    if (!settings) return;

    setSettingsSaving(true);
    setSettingsError('');
    setSettingsSuccess('');

    try {
      const result = await api<{ settings: AppSettings }>('/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          defaultCurrency: settings.defaultCurrency,
          timezone: settings.timezone,
          theme: settings.theme,
          dateFormat: settings.dateFormat,
          notifications: settings.notifications,
        }),
      });

      setSettings(result.settings);
      setSettingsSuccess('Your settings have been saved.');
    } catch (error) {
      setSettingsError(
        error instanceof Error ? error.message : 'Could not save settings.',
      );
    } finally {
      setSettingsSaving(false);
    }
  };

  const loadData = useCallback(async () => {
    setLoading(true);
    setPageError('');

    try {
      const [a, c, t, b] = await Promise.all([
        api<{ accounts: Account[] }>('/finance/accounts'),
        api<{ categories: Category[] }>('/finance/categories'),
        api<{ transactions: Transaction[]; pagination: { totalPages: number } }>(
          '/transactions?limit=100&page=1',
        ),
        api<{ bills: Bill[]; pagination: { totalPages: number } }>(
          '/bills?limit=100&page=1',
        ),
      ]);

      const allTransactions = [...t.transactions];

      for (let page = 2; page <= t.pagination.totalPages; page++) {
        const next = await api<{ transactions: Transaction[] }>(
          `/transactions?limit=100&page=${page}`,
        );
        allTransactions.push(...next.transactions);
      }

      const allBills = [...b.bills];

      for (let page = 2; page <= b.pagination.totalPages; page++) {
        const next = await api<{ bills: Bill[] }>(
          `/bills?limit=100&page=${page}`,
        );
        allBills.push(...next.bills);
      }

      setAccounts(a.accounts);
      setCategories(c.categories);
      setTransactions(allTransactions);
      setBills(allBills);
    } catch (error) {
      setPageError(error instanceof Error ? error.message : 'Unable to load data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    api<{ user: { email: string } }>('/auth/me')
      .then(result => setEmail(result.user.email))
      .catch(() => setEmail(''))
      .finally(() => setChecking(false));
  }, []);

  useEffect(() => {
    if (email) void loadData();
  }, [email, loadData]);

  useEffect(() => {
    if (email && active === 'Settings') {
      void loadSettings();
    }
  }, [email, active, loadSettings]);

  const login = async (event: FormEvent) => {
    event.preventDefault();
    setLoginError('');
    setLoginBusy(true);

    try {
      const result = await api<{ user: { email: string } }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email: loginEmail.trim(),
          password,
        }),
      });

      setEmail(result.user.email);
      setPassword('');
    } catch (error) {
      setLoginError(error instanceof Error ? error.message : 'Login failed.');
    } finally {
      setLoginBusy(false);
    }
  };

  const logout = async () => {
    try {
      await api('/auth/logout', { method: 'POST' });
    } finally {
      setEmail('');
      setAccounts([]);
      setCategories([]);
      setTransactions([]);
      setBills([]);
      setSettings(null);
      setMobileMenuOpen(false);
    }
  };

  const openNewTransaction = () => {
    setEditing(null);
    setTxType('EXPENSE');
    setTxAmount('');
    setTxAccount(accounts[0]?.id || '');
    setTxCategory('');
    setTxDescription('');
    setTxMerchant('');
    setTxPayment('');
    setTxDate(localDate());
    setFormError('');
    setTransactionOpen(true);
  };

  const editTransaction = (tx: Transaction) => {
    setEditing(tx);
    setTxType(tx.type);
    setTxAmount((Number(tx.amountMinor) / 100).toFixed(2));
    setTxAccount(tx.accountId);
    setTxCategory(tx.categoryId || '');
    setTxDescription(tx.description || '');
    setTxMerchant(tx.merchant || '');
    setTxPayment(tx.paymentMethod || '');
    setTxDate(localDate(new Date(tx.occurredAt)));
    setFormError('');
    setTransactionOpen(true);
  };

  const saveTransaction = async (event: FormEvent) => {
    event.preventDefault();
    setFormError('');

    if (!/^\d{1,12}(\.\d{1,2})?$/.test(txAmount) || Number(txAmount) <= 0) {
      setFormError('Enter a valid positive amount.');
      return;
    }

    if (!txAccount) {
      setFormError('Select an account first.');
      return;
    }

    setSaving(true);

    const payload = {
      accountId: txAccount,
      categoryId: txCategory || null,
      type: txType,
      amount: txAmount.trim(),
      description: txDescription.trim() || undefined,
      merchant: txMerchant.trim() || undefined,
      paymentMethod: txPayment.trim() || undefined,
      occurredAt: dateAtNoon(txDate),
    };

    try {
      if (editing) {
        await api(`/transactions/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      } else {
        await api('/transactions', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }

      setTransactionOpen(false);
      await loadData();
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Could not save transaction.');
    } finally {
      setSaving(false);
    }
  };

  const createAccount = async (event: FormEvent) => {
    event.preventDefault();
    setFormError('');

    if (!accountName.trim()) {
      setFormError('Enter an account name.');
      return;
    }

    const amount = Number(openingBalance);

    if (!Number.isFinite(amount) || !Number.isSafeInteger(Math.round(amount * 100))) {
      setFormError('Enter a valid opening balance.');
      return;
    }

    setSaving(true);

    try {
      await api('/finance/accounts', {
        method: 'POST',
        body: JSON.stringify({
          name: accountName.trim(),
          type: accountType,
          currency: 'INR',
          openingBalanceMinor: String(Math.round(amount * 100)),
        }),
      });

      setAccountOpen(false);
      setAccountName('');
      setOpeningBalance('0');
      await loadData();
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Could not create account.');
    } finally {
      setSaving(false);
    }
  };

  const openNewBill = () => {
    setEditingBill(null);
    setBillName('');
    setBillAmount('');
    setBillDate(localDate());
    setBillRecurrence('');
    setFormError('');
    setBillOpen(true);
  };

  const openEditBill = (bill: Bill) => {
    if (bill.status === 'PAID' || bill.status === 'CANCELLED') return;

    setEditingBill(bill);
    setBillName(bill.name);
    setBillAmount((Number(bill.amountMinor) / 100).toFixed(2));
    setBillDate(localDate(new Date(bill.dueDate)));
    setBillRecurrence(bill.recurrenceRule || '');
    setFormError('');
    setBillOpen(true);
  };

  const saveBill = async (event: FormEvent) => {
    event.preventDefault();
    setFormError('');

    if (
      !billName.trim() ||
      !/^\d{1,12}(\.\d{1,2})?$/.test(billAmount) ||
      Number(billAmount) <= 0
    ) {
      setFormError('Enter a bill name and valid amount.');
      return;
    }

    setSaving(true);

    try {
      const payload = {
        name: billName.trim(),
        amount: billAmount.trim(),
        currency: editingBill?.currency || settings?.defaultCurrency || 'INR',
        dueDate: dateAtNoon(billDate),
        recurrenceRule: billRecurrence || null,
      };

      if (editingBill) {
        await api(`/bills/${editingBill.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      } else {
        await api('/bills', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }

      setBillOpen(false);
      setEditingBill(null);
      setBillName('');
      setBillAmount('');
      setBillRecurrence('');
      await loadData();
    } catch (error) {
      setFormError(
        error instanceof Error ? error.message : 'Could not save bill.',
      );
    } finally {
      setSaving(false);
    }
  };

  const payBill = async (event: FormEvent) => {
    event.preventDefault();
    if (!payingBill || !paymentAccount) return;

    setSaving(true);
    setFormError('');

    try {
      await api(`/bills/${payingBill.id}/pay`, {
        method: 'POST',
        body: JSON.stringify({
          accountId: paymentAccount,
          categoryId: paymentCategory || null,
          paidAt: new Date().toISOString(),
          paymentMethod: 'Manual',
        }),
      });

      setPayingBill(null);
      await loadData();
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Bill payment failed.');
    } finally {
      setSaving(false);
    }
  };

  const deleteTransaction = async (tx: Transaction) => {
    if (!window.confirm(`Move "${tx.description || tx.type.toLowerCase()}" to deleted records?`)) return;

    try {
      await api(`/transactions/${tx.id}`, { method: 'DELETE' });
      await loadData();
    } catch (error) {
      setPageError(error instanceof Error ? error.message : 'Delete failed.');
    }
  };

  const cancelBill = async (bill: Bill) => {
    if (!window.confirm(`Cancel bill "${bill.name}"?`)) return;

    try {
      await api(`/bills/${bill.id}`, { method: 'DELETE' });
      await loadData();
    } catch (error) {
      setPageError(error instanceof Error ? error.message : 'Could not cancel bill.');
    }
  };

  const filteredTransactions = useMemo(() => {
    const q = search.trim().toLowerCase();

    return transactions.filter(tx => {
      const matchesType = filterType === 'ALL' || tx.type === filterType;

      const text = [
        tx.description,
        tx.merchant,
        tx.account?.name,
        tx.category?.name,
      ].join(' ').toLowerCase();

      return matchesType && (!q || text.includes(q));
    });
  }, [transactions, search, filterType]);

  const stats = useMemo(() => {
    const now = new Date();

    const monthTransactions = transactions.filter(tx => {
      const d = new Date(tx.occurredAt);
      return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
    });

    const sum = (items: Transaction[], type: 'INCOME' | 'EXPENSE') =>
      items
        .filter(tx => tx.type === type && tx.currency === 'INR')
        .reduce((total, tx) => total + Number(tx.amountMinor), 0);

    const opening = accounts
      .filter(a => a.currency === 'INR')
      .reduce((total, a) => total + Number(a.openingBalanceMinor), 0);

    return {
      income: sum(monthTransactions, 'INCOME'),
      expenses: sum(monthTransactions, 'EXPENSE'),
      balance: opening + sum(transactions, 'INCOME') - sum(transactions, 'EXPENSE'),
    };
  }, [transactions, accounts]);

  const categoryTotals = useMemo(() => {
    const totals = new Map<string, number>();
    const start = new Date();

    start.setDate(1);
    start.setHours(0, 0, 0, 0);

    transactions
      .filter(
        tx =>
          tx.type === 'EXPENSE' &&
          tx.currency === 'INR' &&
          new Date(tx.occurredAt) >= start,
      )
      .forEach(tx => {
        const name = tx.category?.name || 'Uncategorised';
        totals.set(name, (totals.get(name) || 0) + Number(tx.amountMinor));
      });

    return [...totals.entries()].sort((a, b) => b[1] - a[1]);
  }, [transactions]);

  const pendingBills = bills.filter(
    b => b.status === 'PENDING' || b.status === 'OVERDUE',
  );

  const categoriesForType = categories.filter(c => c.kind === txType);

  if (checking) {
    return (
      <div className="auth-screen">
        <div className="auth-card">Checking your private workspace...</div>
      </div>
    );
  }

  if (!email) {
    return (
      <div className="auth-screen">
        <div className="auth-card">
          <div className="brand auth-brand">
            <div className="brand-mark">M</div>
            <div>
              <b>MYBUDGET</b>
              <small>PRIVATE FINANCE</small>
            </div>
          </div>

          <h1>Welcome back.</h1>
          <p>Sign in to access your personal finance workspace.</p>

          <form onSubmit={login}>
            <label>Email address</label>
            <input
              type="email"
              required
              autoComplete="username"
              value={loginEmail}
              onChange={e => setLoginEmail(e.target.value)}
            />

            <label>Password</label>
            <input
              type="password"
              required
              minLength={12}
              autoComplete="current-password"
              value={password}
              onChange={e => setPassword(e.target.value)}
            />

            {loginError && <div className="form-error">{loginError}</div>}

            <button className="primary full" disabled={loginBusy}>
              {loginBusy ? 'Signing in...' : 'Sign in'}
            </button>
          </form>

          <small className="auth-note">
            Private owner account · No public registration
          </small>
        </div>
      </div>
    );
  }
      return (
    <div className="app-shell">
      <div className="scene" aria-hidden="true">
        <div className="scene-glow scene-glow-one" />
        <div className="scene-glow scene-glow-two" />
      </div>

      <aside className={`sidebar ${mobileMenuOpen ? 'mobile-menu-open' : ''}`}>
        <div className="brand">
          <div className="brand-mark">M</div>
          <div>
            <b>MYBUDGET</b>
            <small>PERSONAL FINANCE</small>
          </div>
        </div>

        <div className="workspace-label">WORKSPACE</div>

        <nav id="mobile-navigation">
          {navigation.map(({ name, icon: Icon }) => (
            <button
              key={name}
              className={`nav-item ${active === name ? 'active' : ''}`}
              onClick={() => {
                setActive(name);
                setMobileMenuOpen(false);
              }}
            >
              <Icon size={18} />
              <span>{name}</span>
            </button>
          ))}
        </nav>

        <div className="side-bottom">
          <div className="secure">
            <ShieldCheck size={17} />
            <span>
              Private workspace
              <br />
              <small>Your data stays yours</small>
            </span>
          </div>

          <button className="nav-item" onClick={logout}>
            <LogOut size={18} />
            Sign out
          </button>

          <button
            className="nav-item"
            onClick={() => {
              setPageError('');
              setActive('Settings');
              setMobileMenuOpen(false);
            }}
          >
            <CircleHelp size={18} />
            Help & support
          </button>
        </div>
      </aside>

      {mobileMenuOpen && (
        <button
          type="button"
          className="mobile-menu-overlay"
          aria-label="Close navigation menu"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      <main className="main">
        <header className="topbar">
          <div>
            <span className="eyebrow">PERSONAL FINANCE / MY WORKSPACE</span>
            <h1>{active}</h1>
          </div>

          <div className="top-actions">
            <button
              className="icon-btn"
              aria-label="Refresh"
              onClick={() => void loadData()}
            >
              <RefreshCw size={17} />
            </button>
            <div className="avatar">{email.slice(0, 2).toUpperCase()}</div>
          </div>
        </header>

        {pageError && <div className="form-error page-error">{pageError}</div>}
        {loading && (
          <div className="loading-indicator">
            Loading your financial records...
          </div>
        )}

        {active === 'Overview' && (
          <>
            <section className="welcome">
              <div>
                <span className="eyebrow">
                  {new Date().toLocaleDateString('en-IN', {
                    weekday: 'long',
                    day: 'numeric',
                    month: 'long',
                    year: 'numeric',
                  }).toUpperCase()}
                </span>
                <h2>Your money, in focus.</h2>
                <p>A clear view of your financial life starts here.</p>
              </div>

              <button className="primary" onClick={openNewTransaction}>
                <Plus size={17} />
                Add transaction
              </button>
            </section>

            <section className="stats">
              <article className="stat-card featured">
                <div className="stat-head">
                  Tracked INR balance <Wallet size={18} />
                </div>
                <div className="stat-value">{money(stats.balance)}</div>
                <div className="stat-foot">
                  Opening balances + recorded income - expenses
                </div>
              </article>

              <article className="stat-card">
                <div className="stat-head">
                  Income this month <ArrowDownLeft size={18} />
                </div>
                <div className="stat-value">{money(stats.income)}</div>
                <div className="stat-foot positive">Recorded income</div>
              </article>

              <article className="stat-card">
                <div className="stat-head">
                  Expenses this month <ArrowUpRight size={18} />
                </div>
                <div className="stat-value">{money(stats.expenses)}</div>
                <div className="stat-foot">Recorded expenses</div>
              </article>

              <article className="stat-card">
                <div className="stat-head">
                  Net this month <Activity size={18} />
                </div>
                <div className="stat-value">
                  {money(stats.income - stats.expenses)}
                </div>
                <div className="stat-foot">Income minus expenses</div>
              </article>
            </section>

            <section className="content-grid">
              <article className="panel">
                <div className="panel-head">
                  <div>
                    <h3>Monthly cash flow</h3>
                    <p>Recorded this month</p>
                  </div>
                </div>

                <div className="cashflow-summary">
                  <div>
                    <span>Income</span>
                    <b className="positive">{money(stats.income)}</b>
                  </div>
                  <div>
                    <span>Expenses</span>
                    <b>{money(stats.expenses)}</b>
                  </div>
                  <div>
                    <span>Net</span>
                    <b>{money(stats.income - stats.expenses)}</b>
                  </div>
                </div>
              </article>

              <article className="panel">
                <div className="panel-head">
                  <div>
                    <h3>Accounts</h3>
                    <p>Your manually tracked accounts</p>
                  </div>

                  <button
                    className="text-btn"
                    onClick={() => {
                      setFormError('');
                      setAccountOpen(true);
                    }}
                  >
                    Add account
                  </button>
                </div>

                {accounts.length ? (
                  <div className="account-list">
                    {accounts.map(a => (
                      <div className="account-row" key={a.id}>
                        <span>
                          <Wallet size={16} />
                          {a.name}
                        </span>
                        <small>
                          {a.type.replaceAll('_', ' ')} · {a.currency}
                        </small>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="empty-row">
                    No accounts yet. Create one to begin.
                  </div>
                )}
              </article>
            </section>

            <section className="panel transactions">
              <div className="panel-head">
                <div>
                  <h3>Recent transactions</h3>
                  <p>Your latest money movements</p>
                </div>
                <button
                  className="text-btn"
                  onClick={() => setActive('Transactions')}
                >
                  View all
                </button>
              </div>

              <TransactionList
                transactions={transactions.slice(0, 6)}
                onEdit={editTransaction}
                onDelete={deleteTransaction}
              />
            </section>
          </>
        )}

        {active === 'Transactions' && (
          <section className="panel transactions-page">
            <div className="transactions-toolbar">
              <div>
                <h3>All transactions</h3>
                <p>
                  Manually recorded income and expenses, including historical entries.
                </p>
              </div>

              <button className="primary" onClick={openNewTransaction}>
                <Plus size={16} />
                Add transaction
              </button>
            </div>

            <div className="filters">
              <input
                placeholder="Search description, merchant, account..."
                value={search}
                onChange={e => setSearch(e.target.value)}
              />

              <select
                value={filterType}
                onChange={e => setFilterType(e.target.value)}
              >
                <option value="ALL">All types</option>
                <option value="INCOME">Income</option>
                <option value="EXPENSE">Expense</option>
              </select>
            </div>

            <TransactionList
              transactions={filteredTransactions}
              onEdit={editTransaction}
              onDelete={deleteTransaction}
            />
          </section>
        )}

        {active === 'Accounts' && (
          <section className="panel transactions-page">
            <div className="transactions-toolbar">
              <div>
                <h3>Your accounts</h3>
                <p>Accounts configured for manual tracking.</p>
              </div>

              <button
                className="primary"
                onClick={() => {
                  setFormError('');
                  setAccountOpen(true);
                }}
              >
                <Plus size={16} />
                Add account
              </button>
            </div>

            <div className="account-list">
              {accounts.map(a => (
                <div className="account-row" key={a.id}>
                  <span>
                    <Wallet size={18} />
                    <b>{a.name}</b>
                  </span>
                  <span>
                    {a.type.replaceAll('_', ' ')} · {a.currency}
                  </span>
                  <strong>{money(a.openingBalanceMinor, a.currency)}</strong>
                </div>
              ))}
            </div>

            {!accounts.length && (
              <div className="empty-row">No accounts created yet.</div>
            )}
          </section>
        )}

        {active === 'Bills & subscriptions' && (
          <section className="transactions-page bills-page">
            <div className="bills-heading">
              <div>
                <span className="eyebrow">PAYMENTS & COMMITMENTS</span>
                <h2>Bills & subscriptions</h2>
                <p>Stay ahead of upcoming payments and recurring expenses.</p>
              </div>

              <button className="primary" onClick={openNewBill}>
                <Plus size={17} />
                Add bill
              </button>
            </div>

            <div className="bill-summary">
              <article className="bill-stat">
                <span>Unpaid bills</span>
                <strong>{pendingBills.length}</strong>
                <small>Pending and overdue</small>
              </article>

              <article className="bill-stat">
                <span>Outstanding amount</span>
                <strong>
                  {money(
                    pendingBills
                      .filter(b => b.currency === 'INR')
                      .reduce((sum, b) => sum + Number(b.amountMinor), 0),
                  )}
                </strong>
                <small>INR outstanding</small>
              </article>

              <article className="bill-stat">
                <span>Overdue bills</span>
                <strong className="bill-overdue-number">
                  {bills.filter(b => b.status === 'OVERDUE').length}
                </strong>
                <small>Past their due date</small>
              </article>

              <article className="bill-stat">
                <span>Paid bills</span>
                <strong className="bill-paid-number">
                  {bills.filter(b => b.status === 'PAID').length}
                </strong>
                <small>Recorded as paid</small>
              </article>
            </div>

            <section className="panel bill-panel">
              <div className="bill-panel-heading">
                <div>
                  <h3>Your bills</h3>
                  <p>
                    {bills.length} recorded payment
                    {bills.length === 1 ? '' : 's'}
                  </p>
                </div>

                <button className="text-btn" onClick={() => void loadData()}>
                  <RefreshCw size={14} />
                  Refresh
                </button>
              </div>

              {bills.length > 0 ? (
                <div className="bill-list">
                  {bills.map(b => (
                    <article className="bill-card" key={b.id}>
                      <div className="bill-card-icon">
                        <Receipt size={21} />
                      </div>

                      <div className="bill-card-main">
                        <div className="bill-card-title">
                          <h4>{b.name}</h4>
                          <span className={`bill-status ${b.status.toLowerCase()}`}>
                            <span className="bill-status-dot" />
                            {b.status === 'PENDING'
                              ? 'Pending'
                              : b.status === 'OVERDUE'
                                ? 'Overdue'
                                : b.status === 'PAID'
                                  ? 'Paid'
                                  : 'Cancelled'}
                          </span>
                        </div>

                        <div className="bill-card-meta">
                          <span>
                            <CalendarDays size={13} />
                            Due{' '}
                            {new Date(b.dueDate).toLocaleDateString('en-IN', {
                              day: '2-digit',
                              month: 'short',
                              year: 'numeric',
                            })}
                          </span>

                          {b.recurrenceRule && (
                            <span className="bill-frequency">
                              {b.recurrenceRule.replaceAll('_', ' ')}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="bill-card-amount">
                        <strong>{money(b.amountMinor, b.currency)}</strong>
                        <small>Bill amount</small>
                      </div>

                      <div className="bill-card-actions">
                        {(b.status === 'PENDING' || b.status === 'OVERDUE') && (
                          <>
                            <button
                              className="secondary compact"
                              disabled={saving}
                              onClick={() => {
                                setPayingBill(b);
                                setPaymentAccount(
                                  accounts.find(a => a.currency === b.currency)?.id || '',
                                );
                                setPaymentCategory(
                                  categories.find(c => c.kind === 'EXPENSE')?.id || '',
                                );
                                setFormError('');
                              }}
                            >
                              Mark paid
                            </button>

                            <button
                              type="button"
                              className="icon-btn small-icon"
                              title="Edit bill"
                              aria-label={`Edit ${b.name}`}
                              onClick={() => openEditBill(b)}
                            >
                              <Pencil size={15} />
                            </button>

                            <button
                              type="button"
                              className="icon-btn small-icon bill-cancel"
                              title="Cancel bill"
                              aria-label={`Cancel ${b.name}`}
                              onClick={() => void cancelBill(b)}
                            >
                              <Trash2 size={15} />
                            </button>
                          </>
                        )}
                      </div>
                    </article>
                  ))}
                </div>
              ) : (
                <div className="bill-empty">
                  <div className="bill-empty-icon">
                    <Receipt size={25} />
                  </div>
                  <h3>No bills recorded yet</h3>
                  <p>Add electricity, rent, internet or other recurring payments.</p>

                  <button className="primary" onClick={openNewBill}>
                    <Plus size={16} />
                    Add your first bill
                  </button>
                </div>
              )}
            </section>
          </section>
        )}

        {active === 'Analytics' && (
          <section className="panel transactions-page">
            <div className="transactions-toolbar">
              <div>
                <h3>Spending breakdown</h3>
                <p>Current-month INR expenses by category.</p>
              </div>
            </div>

            {categoryTotals.length ? (
              <div className="analytics-bars">
                {categoryTotals.map(([name, value]) => (
                  <div className="analytics-row" key={name}>
                    <div>
                      <span>{name}</span>
                      <b>{money(value)}</b>
                    </div>
                    <div className="analytics-track">
                      <div
                        className="analytics-fill"
                        style={{
                          width: `${Math.max(
                            2,
                            (value / categoryTotals[0][1]) * 100,
                          )}%`,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="empty-row">
                No expense data for this month yet.
              </div>
            )}
          </section>
        )}

        {(['Budgets', 'Purchases', 'Savings'] as Page[]).includes(active) && (
          <section className="panel section-placeholder">
            <div className="chart-orb">
              <ShieldCheck size={24} />
            </div>
            <h3>{active}</h3>
            <p>
              This module is not connected yet. The required backend endpoints
              have not been implemented. No data will be falsely shown as saved.
            </p>
            <p className="field-hint">
              Backend routes and tests must be implemented before this module
              can persist data.
            </p>
          </section>
        )}
                {active === 'Settings' && (
          <section className="settings-page">
            <div className="settings-heading">
              <span className="eyebrow">PREFERENCES & WORKSPACE</span>
              <h2>Settings</h2>
              <p>Manage the preferences used by your personal finance workspace.</p>
            </div>

            <form className="panel settings-panel" onSubmit={saveSettings}>
              {settingsLoading ? (
                <div className="loading-indicator">Loading your settings...</div>
              ) : !settings ? (
                <div className="form-error">
                  {settingsError || 'Settings could not be loaded. Try refreshing.'}
                  <button type="button" className="text-btn" onClick={() => void loadSettings()}>
                    Retry
                  </button>
                </div>
              ) : (
                <>
                  <section className="settings-section">
                    <div>
                      <h3>Regional preferences</h3>
                      <p>Choose the currency, timezone and date format used by the workspace.</p>
                    </div>

                    <label>
                      Default currency
                      <select
                        value={settings.defaultCurrency}
                        onChange={e => setSettings(current => current ? ({
                          ...current,
                          defaultCurrency: e.target.value,
                        }) : current)}
                      >
                        <option value="INR">Indian Rupee (INR)</option>
                        <option value="USD">US Dollar (USD)</option>
                        <option value="EUR">Euro (EUR)</option>
                        <option value="GBP">British Pound (GBP)</option>
                        <option value="AED">UAE Dirham (AED)</option>
                      </select>
                    </label>

                    <label>
                      Timezone
                      <select
                        value={settings.timezone}
                        onChange={e => setSettings(current => current ? ({
                          ...current,
                          timezone: e.target.value,
                        }) : current)}
                      >
                        <option value="Asia/Kolkata">Asia/Kolkata</option>
                        <option value="Asia/Dubai">Asia/Dubai</option>
                        <option value="Asia/Singapore">Asia/Singapore</option>
                        <option value="Europe/London">Europe/London</option>
                        <option value="America/New_York">America/New_York</option>
                        <option value="UTC">UTC</option>
                      </select>
                    </label>

                    <label>
                      Date format
                      <select
                        value={settings.dateFormat}
                        onChange={e => setSettings(current => current ? ({
                          ...current,
                          dateFormat: e.target.value as AppSettings['dateFormat'],
                        }) : current)}
                      >
                        <option value="DD/MM/YYYY">DD/MM/YYYY</option>
                        <option value="MM/DD/YYYY">MM/DD/YYYY</option>
                        <option value="YYYY-MM-DD">YYYY-MM-DD</option>
                      </select>
                    </label>
                  </section>

                  <section className="settings-section">
                    <div>
                      <h3>Appearance</h3>
                      <p>Choose your preferred application theme.</p>
                    </div>

                    <label>
                      Theme
                      <select
                        value={settings.theme}
                        onChange={e => setSettings(current => current ? ({
                          ...current,
                          theme: e.target.value as AppSettings['theme'],
                        }) : current)}
                      >
                        <option value="dark">Dark</option>
                        <option value="light">Light</option>
                        <option value="system">Follow system</option>
                      </select>
                    </label>
                  </section>

                  <section className="settings-section">
                    <div>
                      <h3>Notification preferences</h3>
                      <p>
                        These preferences are saved, but notification delivery
                        is not implemented yet.
                      </p>
                    </div>

                    <label className="settings-toggle">
                      <span>
                        <b>Bill reminders</b>
                        <small>Preference for upcoming bill reminders.</small>
                      </span>
                      <input
                        type="checkbox"
                        checked={settings.notifications.billReminders}
                        onChange={e => setSettings(current => current ? ({
                          ...current,
                          notifications: {
                            ...current.notifications,
                            billReminders: e.target.checked,
                          },
                        }) : current)}
                      />
                    </label>

                    <label className="settings-toggle">
                      <span>
                        <b>Payment alerts</b>
                        <small>Preference for payment-related alerts.</small>
                      </span>
                      <input
                        type="checkbox"
                        checked={settings.notifications.paymentAlerts}
                        onChange={e => setSettings(current => current ? ({
                          ...current,
                          notifications: {
                            ...current.notifications,
                            paymentAlerts: e.target.checked,
                          },
                        }) : current)}
                      />
                    </label>
                  </section>

                  {settingsError && <div className="form-error">{settingsError}</div>}
                  {settingsSuccess && (
                    <div className="settings-success">{settingsSuccess}</div>
                  )}

                  <div className="settings-footer">
                    <button className="primary" disabled={settingsSaving}>
                      {settingsSaving ? 'Saving...' : 'Save settings'}
                    </button>
                  </div>
                </>
              )}
            </form>
          </section>
        )}

      </main>

      <nav className="mobile-bottom-nav" aria-label="Primary mobile navigation">
        <button
          type="button"
          className={active === 'Overview' ? 'active' : ''}
          onClick={() => {
            setActive('Overview');
            setMobileMenuOpen(false);
          }}
        >
          <LayoutDashboard size={21} />
          <span>Home</span>
        </button>

        <button
          type="button"
          className={active === 'Transactions' ? 'active' : ''}
          onClick={() => {
            setActive('Transactions');
            setMobileMenuOpen(false);
          }}
        >
          <ArrowUpRight size={21} />
          <span>Transactions</span>
        </button>

        <button
          type="button"
          className={active === 'Budgets' ? 'active' : ''}
          onClick={() => {
            setActive('Budgets');
            setMobileMenuOpen(false);
          }}
        >
          <BarChart3 size={21} />
          <span>Budgets</span>
        </button>

        <button
          type="button"
          className={mobileMenuOpen ? 'active' : ''}
          aria-expanded={mobileMenuOpen}
          aria-controls="mobile-navigation"
          onClick={() => setMobileMenuOpen(open => !open)}
        >
          <Menu size={21} />
          <span>More</span>
        </button>
      </nav>

      {transactionOpen && (
        <div
          className="modal-backdrop"
          onMouseDown={e => {
            if (e.target === e.currentTarget) setTransactionOpen(false);
          }}
        >
          <form className="modal transaction-modal" onSubmit={saveTransaction}>
            <div className="panel-head">
              <div>
                <h3>{editing ? 'Edit transaction' : 'Add transaction'}</h3>
                <p>Enter your income or expense.</p>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setTransactionOpen(false)}
              >
                <X size={18} />
              </button>
            </div>

            <div className="type-switch">
              <button
                type="button"
                className={txType === 'EXPENSE' ? 'selected expense' : ''}
                onClick={() => {
                  setTxType('EXPENSE');
                  setTxCategory('');
                }}
              >
                Expense
              </button>
              <button
                type="button"
                className={txType === 'INCOME' ? 'selected income' : ''}
                onClick={() => {
                  setTxType('INCOME');
                  setTxCategory('');
                }}
              >
                Income
              </button>
            </div>

            <label>Amount (INR) *</label>
            <input
              type="number"
              min="0.01"
              step="0.01"
              required
              value={txAmount}
              onChange={e => setTxAmount(e.target.value)}
            />

            <label>Account *</label>
            <select
              required
              value={txAccount}
              onChange={e => setTxAccount(e.target.value)}
            >
              <option value="">Select account</option>
              {accounts.map(a => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </select>

            <label>Category</label>
            <select
              value={txCategory}
              onChange={e => setTxCategory(e.target.value)}
            >
              <option value="">No category</option>
              {categoriesForType.map(c => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>

            <label>Description</label>
            <input
              maxLength={500}
              value={txDescription}
              onChange={e => setTxDescription(e.target.value)}
              placeholder="What was this transaction for?"
            />

            <div className="form-two-columns">
              <div>
                <label>Merchant / source</label>
                <input
                  maxLength={200}
                  value={txMerchant}
                  onChange={e => setTxMerchant(e.target.value)}
                />
              </div>

              <div>
                <label>Payment method</label>
                <input
                  maxLength={100}
                  value={txPayment}
                  onChange={e => setTxPayment(e.target.value)}
                  placeholder="Cash, UPI, card"
                />
              </div>
            </div>

            <label>Transaction date *</label>
            <input
              type="date"
              required
              value={txDate}
              onChange={e => setTxDate(e.target.value)}
            />

            {formError && <div className="form-error">{formError}</div>}

            <button
              className="primary full"
              disabled={saving || !accounts.length}
            >
              {saving
                ? 'Saving...'
                : editing
                  ? 'Save changes'
                  : 'Save transaction'}
            </button>
          </form>
        </div>
      )}

      {accountOpen && (
        <div
          className="modal-backdrop"
          onMouseDown={e => {
            if (e.target === e.currentTarget) setAccountOpen(false);
          }}
        >
          <form className="modal" onSubmit={createAccount}>
            <div className="panel-head">
              <div>
                <h3>Create account</h3>
                <p>Cash, bank, wallet or credit card.</p>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setAccountOpen(false)}
              >
                <X size={18} />
              </button>
            </div>

            <label>Account name *</label>
            <input
              required
              maxLength={120}
              value={accountName}
              onChange={e => setAccountName(e.target.value)}
              placeholder="e.g. Cash, SBI, Google Pay"
            />

            <label>Account type *</label>
            <select
              value={accountType}
              onChange={e => setAccountType(e.target.value)}
            >
              <option value="BANK">Bank account</option>
              <option value="CASH">Cash</option>
              <option value="WALLET">UPI / Wallet</option>
              <option value="CREDIT_CARD">Credit card</option>
              <option value="OTHER">Other</option>
            </select>

            <label>Opening balance (INR)</label>
            <input
              type="number"
              step="0.01"
              value={openingBalance}
              onChange={e => setOpeningBalance(e.target.value)}
            />

            {formError && <div className="form-error">{formError}</div>}

            <button className="primary full" disabled={saving}>
              {saving ? 'Creating...' : 'Create account'}
            </button>
          </form>
        </div>
      )}

      {billOpen && (
        <div
          className="modal-backdrop"
          onMouseDown={e => {
            if (e.target === e.currentTarget) {
              setBillOpen(false);
              setEditingBill(null);
            }
          }}
        >
          <form className="modal" onSubmit={saveBill}>
            <div className="panel-head">
              <div>
                <h3>{editingBill ? 'Edit bill' : 'Add bill'}</h3>
                <p>
                  {editingBill
                    ? 'Update the bill details.'
                    : 'Track a bill and its due date.'}
                </p>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => {
                  setBillOpen(false);
                  setEditingBill(null);
                }}
              >
                <X size={18} />
              </button>
            </div>

            <label>Bill name *</label>
            <input
              required
              maxLength={150}
              value={billName}
              onChange={e => setBillName(e.target.value)}
              placeholder="Electricity, rent, internet..."
            />

            <label>Amount ({editingBill?.currency || settings?.defaultCurrency || 'INR'}) *</label>
            <input
              type="number"
              min="0.01"
              step="0.01"
              required
              value={billAmount}
              onChange={e => setBillAmount(e.target.value)}
            />

            <label>Due date *</label>
            <input
              type="date"
              required
              value={billDate}
              onChange={e => setBillDate(e.target.value)}
            />

            <label>Recurrence note</label>
            <select
              value={billRecurrence}
              onChange={e => setBillRecurrence(e.target.value)}
            >
              <option value="">One-time</option>
              <option value="WEEKLY">Weekly</option>
              <option value="MONTHLY">Monthly</option>
              <option value="QUARTERLY">Quarterly</option>
              <option value="YEARLY">Yearly</option>
            </select>

            {formError && <div className="form-error">{formError}</div>}

            <button className="primary full" disabled={saving}>
              {saving
                ? 'Saving...'
                : editingBill
                  ? 'Save bill changes'
                  : 'Save bill'}
            </button>
          </form>
        </div>
      )}

      {payingBill && (
        <div
          className="modal-backdrop"
          onMouseDown={e => {
            if (e.target === e.currentTarget) setPayingBill(null);
          }}
        >
          <form className="modal" onSubmit={payBill}>
            <div className="panel-head">
              <div>
                <h3>Record bill payment</h3>
                <p>
                  {payingBill.name} · {money(payingBill.amountMinor, payingBill.currency)}
                </p>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setPayingBill(null)}
              >
                <X size={18} />
              </button>
            </div>

            <label>Paid from account *</label>
            <select
              required
              value={paymentAccount}
              onChange={e => setPaymentAccount(e.target.value)}
            >
              <option value="">Select account</option>
              {accounts
                .filter(a => a.currency === payingBill.currency)
                .map(a => (
                  <option key={a.id} value={a.id}>{a.name}</option>
                ))}
            </select>

            <label>Expense category</label>
            <select
              value={paymentCategory}
              onChange={e => setPaymentCategory(e.target.value)}
            >
              <option value="">No category</option>
              {categories
                .filter(c => c.kind === 'EXPENSE')
                .map(c => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
            </select>

            {formError && <div className="form-error">{formError}</div>}

            <button
              className="primary full"
              disabled={saving || !paymentAccount}
            >
              {saving ? 'Saving...' : 'Confirm payment'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

function TransactionList({ transactions, onEdit, onDelete }: {
  transactions: Transaction[];
  onEdit: (tx: Transaction) => void;
  onDelete: (tx: Transaction) => void;
}) {
  if (!transactions.length) {
    return (
      <div className="empty-row">
        No transactions found. Add an income or expense to get started.
      </div>
    );
  }

  return (
    <div className="transaction-list">
      {transactions.map(tx => (
        <div className="transaction-row" key={tx.id}>
          <div className={`transaction-icon ${tx.type.toLowerCase()}`}>
            {tx.type === 'INCOME'
              ? <ArrowDownLeft size={18} />
              : <ArrowUpRight size={18} />}
          </div>

          <div className="transaction-description">
            <b>
              {tx.description || (tx.type === 'INCOME' ? 'Income' : 'Expense')}
            </b>
            <span>
              {tx.category?.name || 'Uncategorised'} · {tx.account?.name || 'Account'} ·{' '}
              {new Date(tx.occurredAt).toLocaleDateString('en-IN')}
            </span>
          </div>

          <strong className={tx.type === 'INCOME' ? 'positive' : ''}>
            {tx.type === 'INCOME' ? '+' : '−'}
            {money(tx.amountMinor, tx.currency)}
          </strong>

          <div className="transaction-actions">
            <button
              className="icon-btn small-icon"
              title="Edit"
              onClick={() => onEdit(tx)}
            >
              <Pencil size={14} />
            </button>
            <button
              className="icon-btn small-icon"
              title="Delete"
              onClick={() => onDelete(tx)}
            >
              <Trash2 size={14} />
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}