import './style.css'
import { html, reactive } from '@arrow-js/core'


const savedDarkMode = localStorage.getItem('grocery_dark_mode') === 'true';

if (savedDarkMode) {
    document.body.classList.add('dark-mode');
}

const store = reactive({
  currentUser: null,
  currentView: 'login',
  searchQuery: '',
  darkMode: savedDarkMode,
    pushEnabled: false,
  stats: { saved: 0, wasted: 0 },
    history: [],
    groceries: []
})

// load user data din backend
async function loadUserData(user) {
        if (!user) return;
        try {
                const q = encodeURIComponent(user);
                const gRes = await fetch(`/api/groceries?user=${q}`);
                const groceries = await gRes.json();
                store.groceries = groceries;

                const hRes = await fetch(`/api/history?user=${q}`);
                store.history = await hRes.json();

                const sRes = await fetch(`/api/stats?user=${q}`);
                store.stats = await sRes.json();
        } catch (err) {
                console.error('Failed to load user data', err);
                alert('Could not load data from backend. Is the server running?');
        }
}

function toggleDarkMode() {
    store.darkMode = !store.darkMode;
    if (store.darkMode) {
        document.body.classList.add('dark-mode');
        localStorage.setItem('grocery_dark_mode', 'true');
    } else {
        document.body.classList.remove('dark-mode');
        localStorage.setItem('grocery_dark_mode', 'false');
    }
}

function getTomorrowDate() {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return d.toISOString().split('T')[0];
}

function getTodayDateFormatted() {
    return new Date().toLocaleDateString('en-GB'); // formatul: DD/MM/YYYY
}

function testeazaNotificarea() {
    if (!("Notification" in window)) {
        alert("This browser does not support Push Notifications.");
        return;
    }
    
    Notification.requestPermission().then(permission => {
        if (permission === "granted") {
            const myItems = store.groceries.filter(item => item.holder === store.currentUser);
            const produseCritice = myItems.filter(item => {
                const status = getStareProdus(item.exp).status;
                return (status === 'expired' || status === 'soon') && item.qty > 0;
            });

            if (produseCritice.length > 0) {
                new Notification("Fridge Alert", {
                    body: `You have ${produseCritice.length} items expiring or expired!`,
                    icon: '/vite.svg'
                });
            } else {
                alert("No expired items! Everything is fresh.");
            }
        } else {
            alert("You must allow notifications in your browser settings.");
        }
    }).catch(err => console.error(err));
}

// Push NOTIFICATION din front


async function subscribePush() {
    try {
        if (!store.currentUser) throw new Error('not logged in');
        await registerAndSubscribeForPush(store.currentUser);
        store.pushEnabled = true;
        alert('Push notifications enabled.');
    } catch (err) {
        console.error('subscribePush', err);
        alert('Failed to enable push notifications.');
    }
}

async function unsubscribePush() {
    try {
        const reg = await navigator.serviceWorker.getRegistration();
        if (!reg) throw new Error('no service worker');
        const sub = await reg.pushManager.getSubscription();
        if (!sub) { store.pushEnabled = false; return; }
        const endpoint = sub.endpoint;
        await sub.unsubscribe();
        await fetch('/api/unsubscribe', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username: store.currentUser, endpoint })
        });
        store.pushEnabled = false;
        alert('Push notifications disabled.');
    } catch (err) {
        console.error('unsubscribePush', err);
        alert('Failed to disable push notifications.');
    }
}

async function handleLogin() {
    const userVal = document.getElementById('username').value;
    const passVal = document.getElementById('password').value;

    if (!userVal || !passVal) {
        alert("Please enter username and password!");
        return;
    }
    if (passVal.length < 8) {
        alert("Password must be at least 8 characters.");
        return;
    }
    try {
        const res = await fetch('/api/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username: userVal, password: passVal })
        });
        if (!res.ok) {
            const errJson = await res.json();
            if (errJson.error === 'short_password') {
                alert("Password must be at least 8 characters.");
            } else if (errJson.error === 'incorrect_password') {
                alert("Incorrect password.");
            } else {
                alert("Login failed. Backend may be down.");
            }
            return;
        }
        store.currentUser = userVal;
        await loadUserData(userVal);
        try {
            if ('serviceWorker' in navigator && 'PushManager' in window) {
                await registerAndSubscribeForPush(userVal);
            }
        } catch (err) {
            console.warn('Push subscription failed', err);
        }
        // incepe in-page expiry watcher
        try { startExpiryWatcher(); } catch (e) { console.warn('startExpiryWatcher failed', e); }
        store.currentView = 'dashboard';
    } catch (err) {
        console.error(err);
        alert('Login failed. Backend may be down.');
    }
}

// in-page expiry watcher
let expiryWatcherId = null;
let lastNotifiedCount = 0;

function checkAndNotifyItems() {
    if (!store.currentUser) return;
    if (!('Notification' in window)) return;
    const myItems = (store.groceries || []).filter(i => i.holder === store.currentUser && i.qty > 0);
    const produseCritice = myItems.filter(i => {
        const status = getStareProdus(i.exp).status;
        return status === 'expired' || status === 'soon';
    });
    const count = produseCritice.length;
    if (count === 0) { return; }
    if (Notification.permission === 'granted') {
        // Always send a notification on each interval while there are expiring/expired items
        new Notification('Fridge Alert', { body: `You have ${count} item${count>1?'s':''} expiring or expired.`, tag: 'fridge-alert', renotify: true });
    }
}

function startExpiryWatcher() {
    if (expiryWatcherId) clearInterval(expiryWatcherId);
    if ('Notification' in window && Notification.permission === 'default') {
        Notification.requestPermission().catch(() => {});
    }
    checkAndNotifyItems();
    expiryWatcherId = setInterval(async () => {
        try {
            if (!store.currentUser) return;
            await loadUserData(store.currentUser);
            checkAndNotifyItems();
        } catch (e) {
            console.error('expiry watcher failed', e);
        }
    }, 2 * 60 * 1000);
}

function stopExpiryWatcher() {
    if (expiryWatcherId) { clearInterval(expiryWatcherId); expiryWatcherId = null; }
    lastNotifiedCount = 0;
}


function urlBase64ToUint8Array(base64String) {
    const padding = '='.repeat((4 - base64String.length % 4) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const rawData = atob(base64);
    const outputArray = new Uint8Array(rawData.length);
    for (let i = 0; i < rawData.length; ++i) {
        outputArray[i] = rawData.charCodeAt(i);
    }
    return outputArray;
}

async function registerAndSubscribeForPush(username) {
    const reg = await navigator.serviceWorker.register('/sw.js');
    const keyRes = await fetch('/api/vapidPublicKey');
    const { publicKey } = await keyRes.json();
    const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey)
    });
    await fetch('/api/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, subscription: sub })
    });
}

function handleLogout() {
    try { stopExpiryWatcher(); } catch (e) {}
    store.currentUser = null;
    store.searchQuery = '';
    store.currentView = 'login';
}

function getStareProdus(dataString) {
    if (!dataString) return { status: 'ok', color: 'white', text: '' };
    const dataProdus = new Date(dataString);
    const azi = new Date();
    azi.setHours(0,0,0,0); 
    const diferentaTimp = dataProdus.getTime() - azi.getTime();
    const diferentaZile = Math.ceil(diferentaTimp / (1000 * 3600 * 24));

    if (diferentaZile < 0) {
        return { status: 'expired', bg: '#ffdddd', text: '#c0392b', label: 'EXPIRED' };
    }
    if (diferentaZile >= 0 && diferentaZile <= 3) {
        return { status: 'soon', bg: '#fff3cd', text: '#856404', label: 'EXPIRING SOON' };
    }
    return { status: 'ok', bg: 'white', text: 'black', label: '' };
}

function adaugaProdus() {
    const nume = document.getElementById('new-name').value;
    const qty = document.getElementById('new-qty').value;
    const data = document.getElementById('new-date').value;
    const desc = document.getElementById('new-desc').value;

    if (nume && Number(qty) > 0 && data) {
        (async () => {
            try {
                const payload = {
                    name: nume,
                    description: desc || '',
                    qty: Number(qty),
                    initialQty: Number(qty),
                    exp: data,
                    holder: store.currentUser
                };
                const res = await fetch('/api/groceries', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
                if (!res.ok) throw new Error('Failed to add');
                // reload data
                await loadUserData(store.currentUser);
                document.getElementById('new-name').value = '';
                document.getElementById('new-qty').value = '';
                document.getElementById('new-desc').value = '';
            } catch (err) {
                console.error(err);
                alert('Could not add product.');
            }
        })();
    } else {
        alert("Please fill name, qty and date! Description is optional.");
    }
}

function consuma(id) {
    (async () => {
        try {
            const res = await fetch(`/api/groceries/${id}/consume`, { method: 'PUT' });
            if (!res.ok) throw new Error('consume failed');
            await loadUserData(store.currentUser);
        } catch (err) {
            console.error(err);
            alert('Could not consume product.');
        }
    })();
}

function aruncaProdus(id) {
    (async () => {
        try {
            const res = await fetch(`/api/groceries/${id}/discard`, { method: 'PUT' });
            if (!res.ok) throw new Error('discard failed');
            await loadUserData(store.currentUser);
        } catch (err) {
            console.error(err);
            alert('Could not discard product.');
        }
    })();
}

function stergeDinLista(id) {
    (async () => {
        try {
            const res = await fetch(`/api/groceries/${id}`, { method: 'DELETE' });
            if (!res.ok) throw new Error('delete failed');
            await loadUserData(store.currentUser);
        } catch (err) {
            console.error(err);
            alert('Could not delete product.');
        }
    })();
}

function stergeTotFrigiderul() {
    if (confirm("Are you sure you want to delete ALL your products?")) {
        (async () => {
            try {
                const res = await fetch(`/api/groceries?user=${encodeURIComponent(store.currentUser)}`, { method: 'DELETE' });
                if (!res.ok) throw new Error('delete all failed');
                await loadUserData(store.currentUser);
                alert("All products have been removed.");
            } catch (err) {
                console.error(err);
                alert('Could not delete all products.');
            }
        })();
    }
}

function clearHistory() {
    if (confirm("Clear your history log?")) {
        (async () => {
            try {
                const res = await fetch(`/api/history?user=${encodeURIComponent(store.currentUser)}`, { method: 'DELETE' });
                if (!res.ok) throw new Error('clear history failed');
                await loadUserData(store.currentUser);
            } catch (err) {
                console.error(err);
                alert('Could not clear history.');
            }
        })();
    }
}

const LoginPage = html`
  <div class="login-container">
    <h1>Grocery Manager</h1>
    <div class="input-group">
        <label>Username:</label>
        <input id="username" type="text" placeholder="Username" />
        
        <label>Password:</label>
        <input id="password" type="password" placeholder="******" />
    </div>
    
    <button class="btn-primary" @click="${handleLogin}">Login</button>
  </div>
`

const SettingsPage = html`
  <div>
    <button class="btn-back" @click="${() => store.currentView = 'dashboard'}">Back</button>
    
    <div class="settings-container">
        <h2 class="settings-title">Settings</h2>
        
        <div class="profile-card">
            <strong>User Profile</strong>
            <p>Logged in as: <span style="color: #e67e22; font-weight:bold;">${() => store.currentUser}</span></p>
        </div>

        <div class="settings-row">
            <span>Dark Mode</span>
            <button class="btn-blue" @click="${toggleDarkMode}">
                ${() => store.darkMode ? 'Turn OFF' : 'Turn ON'}
            </button>
        </div>

        <div class="settings-row">
            <span>Push Notifications</span>
            <button class="btn-blue" @click="${() => store.pushEnabled ? unsubscribePush() : subscribePush()}">
                ${() => store.pushEnabled ? 'Disable Push' : 'Enable Push'}
            </button>
        </div>
        
        <button class="btn-delete-all" @click="${stergeTotFrigiderul}">
            Delete All Products
        </button>

        <div style="margin-top: 20px;">
            <button class="btn-logout-big" @click="${handleLogout}">
                Log Out
            </button>
        </div>
    </div>
  </div>
`

const HistoryPage = html`
  <div>
    <button class="btn-back" @click="${() => store.currentView = 'dashboard'}">Back</button>
    <h2 style="color: #2c3e50; margin-top: 15px;">Activity History</h2>
    
    ${() => {
        const myHistory = store.history.filter(h => h.holder === store.currentUser);
        if (myHistory.length === 0) return html`<p style="text-align:center; color:#999; margin-top:20px;">No activity yet.</p>`;
        return '';
    }}

    <ul style="margin-top: 20px;">
        ${() => store.history
            .filter(item => item.holder === store.currentUser)
            .slice().reverse() // Inversăm ca să vedem cele mai noi primele
            .map(log => {
                const isConsumed = log.action === 'consumed';
                const cardClass = isConsumed ? 'history-card history-consumed' : 'history-card history-wasted';
                const tagClass = isConsumed ? 'tag-consumed' : 'tag-wasted';
                const tagText = isConsumed ? 'CONSUMED' : `WASTED (${log.qty})`;

                return html`
                <li class="${cardClass}">
                    <div>
                        <strong>${log.name}</strong>
                        <div class="history-date">${log.date}</div>
                    </div>
                    <span class="${tagClass}">${tagText}</span>
                </li>
                `
            })
        }
    </ul>

    ${() => store.history.filter(h => h.holder === store.currentUser).length > 0 ? 
        html`<button class="btn-clear-history" @click="${clearHistory}">Clear History Log</button>` : ''
    }
  </div>
`

const DashboardPage = html`
  <div>
    <div class="header-row">
        <h2>Hello, ${() => store.currentUser}!</h2>
        <div class="header-actions">
            <button class="btn-back" @click="${() => store.currentView = 'settings'}">
                Settings
            </button>
            
            <button class="btn-back" @click="${() => store.currentView = 'history'}">
                History
            </button>

            <button class="btn-primary btn-small" @click="${() => store.currentView = 'shopping'}">
                Shopping List
            </button>
        </div>
    </div>

    <div class="stats-row">
        <div class="stat-card stat-saved">
            <strong>${() => store.stats.saved}</strong> items Saved
        </div>
        <div class="stat-card stat-wasted">
            <strong>${() => store.stats.wasted}</strong> items Wasted
        </div>
    </div>

    <div class="alert-box">
        <span class="alert-text">Expiration Alert (Push)</span>
        <button class="btn-blue" @click="${testeazaNotificarea}">
            Check & Notify
        </button>
    </div>
    
    <div class="add-form">
        <h3>Add Product:</h3>
        <div class="flex-row">
            <input id="new-name" placeholder="Name" style="flex:2" />
            <input id="new-qty" type="number" min="1" placeholder="Qty" style="flex:1" />
            <input id="new-date" type="date" style="flex:1" />
        </div>
        <input id="new-desc" class="input-full" placeholder="Optional info" />
        
        <button class="btn-add" @click="${adaugaProdus}">Add to Fridge</button>
    </div>

    <h3>Your Fridge:</h3>
    
    <input 
        class="search-bar"
        type="text" 
        placeholder="Search products..." 
        @input="${e => store.searchQuery = e.target.value}"
    />

    <ul>
      ${() => store.groceries
        .filter(item => item.holder === store.currentUser)
        .filter(item => item.qty > 0)
        .filter(item => item.name.toLowerCase().includes(store.searchQuery.toLowerCase()))
        .map(item => {
            const stare = getStareProdus(item.exp);
            
            const labelDisplay = stare.label ? 'block' : 'none';
            const isExpired = stare.status === 'expired';
            const discardDisplay = isExpired ? 'inline-block' : 'none';
            const consumeDisplay = !isExpired ? 'inline-block' : 'none';
            const descDisplay = item.description ? 'block' : 'none';

            return html`
            <li class="item-card" style="background-color: ${stare.bg};">
                
                <div class="item-details">
                    <div class="status-label" style="display: ${labelDisplay}; color:${stare.text};">
                        ${stare.label}
                    </div>
                    <div class="item-info">
                        <strong>${item.name}</strong>
                        <div class="item-desc" style="display: ${descDisplay}">
                            ${item.description}
                        </div>
                        <small>Exp: ${item.exp}</small>
                    </div>
                </div>
                
                <div style="text-align:right;">
                    <span style="color: black;">Stock: <strong>${item.qty}</strong> / ${item.initialQty}</span> <br>
                    
                    <button 
                        class="btn-discard"
                        @click="${() => aruncaProdus(item.id)}"
                        style="display: ${discardDisplay}; margin-top:5px;"
                    >
                        Discard
                    </button>

                    <button 
                        class="btn-consume"
                        @click="${() => consuma(item.id)}"
                        style="display: ${consumeDisplay}; margin-top:5px;"
                    >
                        Consume
                    </button>
                </div>
            </li>
          `
        })
      }
    </ul>
  </div>
`

const ShoppingPage = html`
  <div>
    <button class="btn-back" @click="${() => store.currentView = 'dashboard'}">Back</button>
    <h2 style="color: #d63031; margin-top: 15px;">To Buy:</h2>
    <ul>
        ${() => store.groceries
            .filter(item => item.holder === store.currentUser)
            .filter(item => item.qty === 0 || getStareProdus(item.exp).status !== 'ok')
            .map(item => {
                const stare = getStareProdus(item.exp);
                const isExpired = stare.status === 'expired';
                
                let bg, textColor, labelText;
                if (isExpired) {
                    bg = '#ffdddd'; textColor = '#c0392b'; labelText = 'EXPIRED';
                } else if (item.qty === 0) {
                    bg = '#e3f2fd'; textColor = '#0d47a1'; labelText = 'OUT OF STOCK';
                } else {
                    bg = '#fff3cd'; textColor = '#856404'; labelText = stare.label;
                }

                const descDisplay = item.description ? 'block' : 'none';

                return html`
                <li class="item-card" style="background:${bg};">
                    <div class="item-info">
                        <strong>${item.name}</strong>
                        <div class="item-desc" style="display: ${descDisplay}">${item.description}</div>
                        <small style="color:${textColor}; font-weight:bold;">${labelText}</small>
                    </div>
                    <button class="btn-remove" @click="${() => stergeDinLista(item.id)}">Remove</button>
                </li>
                `
            })
        }
    </ul>
  </div>
`

const App = html`
    ${() => {
        if (store.currentView === 'login') return LoginPage;
        if (store.currentView === 'shopping') return ShoppingPage;
        if (store.currentView === 'settings') return SettingsPage;
        if (store.currentView === 'history') return HistoryPage; // Pagina Nouă
        return DashboardPage;
    }}
`

App(document.getElementById('app'));