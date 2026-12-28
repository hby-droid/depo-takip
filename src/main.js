import { createClient } from '@supabase/supabase-js';

// Anahtarlar kodun içinde değil, Vercel Ortam Değişkenlerinden (Environment Variables) okunur
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
const supabase = createClient(supabaseUrl, supabaseKey);

const app = document.getElementById('app');

let currentUser = null;
let userProfile = null;
let products = [];
let warehouses = [];
let stocks = [];
let movements = [];
let activeTab = 'stoklar'; // 'stoklar' | 'islem' | 'gecmis' | 'urun_ekle'
let searchQuery = '';
let isSubmitting = false; // KÖTÜ DURUM: Çift gönderim (double-submit) engeli

async function init() {
  const { data: { session } } = await supabase.auth.getSession();
  if (session) {
    currentUser = session.user;
    await loadAllData();
  }
  render();
}

async function loadAllData() {
  const [profRes, prodRes, whRes, stkRes, movRes] = await Promise.all([
    supabase.from('profiles').select('*').eq('id', currentUser.id).single(),
    supabase.from('products').select('*').order('sku'),
    supabase.from('warehouses').select('*').order('name'),
    supabase.from('stocks').select('*, products(*), warehouses(*)'),
    supabase.from('stock_movements')
      .select('*, products(sku, name, unit), profiles(full_name), source:source_warehouse_id(name), target:target_warehouse_id(name)')
      .order('created_at', { ascending: false })
      .limit(30)
  ]);

  userProfile = profRes.data;
  products = prodRes.data || [];
  warehouses = whRes.data || [];
  stocks = stkRes.data || [];
  movements = movRes.data || [];
}

function render() {
  if (!currentUser) {
    renderLogin();
    return;
  }

  const isManager = userProfile?.role === 'depo_sorumlusu';
  if (!isManager && activeTab === 'urun_ekle') {
    activeTab = 'stoklar';
  }

  app.innerHTML = `
    <!-- Üst Bar -->
    <header class="bg-blue-700 text-white p-4 flex justify-between items-center sticky top-0 z-10">
      <div>
        <h1 class="font-bold text-lg">Depo Takip</h1>
        <p class="text-xs text-blue-100">
          ${userProfile?.full_name || currentUser.email}
          <span class="ml-1 px-2 py-0.5 rounded bg-blue-900 text-[10px] uppercase">
            ${isManager ? 'Sorumlu' : 'Personel'}
          </span>
        </p>
      </div>
      <button id="logoutBtn" class="text-xs bg-blue-800 hover:bg-blue-900 px-3 py-1.5 rounded">Çıkış</button>
    </header>

    <!-- Sekmeler (Sorumlu için 4 sekme, Personel için 3 sekme) -->
    <nav class="grid ${isManager ? 'grid-cols-4' : 'grid-cols-3'} border-b bg-slate-50 text-xs sm:text-sm font-medium">
      <button data-tab="stoklar" class="tab-btn py-3 ${activeTab === 'stoklar' ? 'border-b-2 border-blue-700 text-blue-700 bg-white' : 'text-slate-500'}">Stoklar</button>
      <button data-tab="islem" class="tab-btn py-3 ${activeTab === 'islem' ? 'border-b-2 border-blue-700 text-blue-700 bg-white' : 'text-slate-500'}">İşlem Yap</button>
      <button data-tab="gecmis" class="tab-btn py-3 ${activeTab === 'gecmis' ? 'border-b-2 border-blue-700 text-blue-700 bg-white' : 'text-slate-500'}">Geçmiş</button>
      ${isManager ? `<button data-tab="urun_ekle" class="tab-btn py-3 ${activeTab === 'urun_ekle' ? 'border-b-2 border-blue-700 text-blue-700 bg-white' : 'text-slate-500'}">Ürün Ekle</button>` : ''}
    </nav>

    <!-- İçerik -->
    <main class="p-4 flex-1 overflow-y-auto" id="mainContent"></main>
  `;

  document.getElementById('logoutBtn').onclick = async () => {
    await supabase.auth.signOut();
    currentUser = null;
    userProfile = null;
    activeTab = 'stoklar';
    render();
  };

  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.onclick = () => {
      activeTab = btn.dataset.tab;
      render();
    };
  });

  const main = document.getElementById('mainContent');
  if (activeTab === 'stoklar') renderStocks(main);
  if (activeTab === 'islem') renderOperationForm(main, isManager);
  if (activeTab === 'gecmis') renderHistory(main);
  if (activeTab === 'urun_ekle' && isManager) renderAddProduct(main);
}

function renderLogin() {
  app.innerHTML = `
    <div class="p-6 my-auto">
      <h1 class="text-2xl font-bold text-blue-700 mb-2">Mobil Depo Takip</h1>
      <p class="text-sm text-slate-500 mb-6">Devam etmek için hesabınızla giriş yapın.</p>
      <div id="loginError" class="hidden mb-4 p-3 bg-red-50 text-red-700 text-sm rounded border border-red-200"></div>
      <form id="loginForm" class="space-y-4">
        <div>
          <label class="block text-sm font-medium mb-1">E-posta</label>
          <input type="email" id="email" required placeholder="personel@depo.com" class="w-full border rounded p-2.5 text-sm" />
        </div>
        <div>
          <label class="block text-sm font-medium mb-1">Şifre</label>
          <input type="password" id="password" required placeholder="••••••" class="w-full border rounded p-2.5 text-sm" />
        </div>
        <button type="submit" class="w-full bg-blue-700 text-white py-2.5 rounded font-medium hover:bg-blue-800">Giriş Yap</button>
      </form>
    </div>
  `;

  document.getElementById('loginForm').onsubmit = async (e) => {
    e.preventDefault();
    const email = document.getElementById('email').value;
    const password = document.getElementById('password').value;
    const errBox = document.getElementById('loginError');
    errBox.classList.add('hidden');

    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      errBox.textContent = 'Giriş başarısız: ' + error.message;
      errBox.classList.remove('hidden');
      return;
    }
    currentUser = data.user;
    await loadAllData();
    render();
  };
}

function renderStocks(container) {
  const filtered = stocks.filter(s => {
    const q = searchQuery.toLowerCase();
    return s.products?.name.toLowerCase().includes(q) || s.products?.sku.toLowerCase().includes(q);
  });

  container.innerHTML = `
    <input type="text" id="searchInput" value="${searchQuery}" placeholder="Ürün kodu (SKU) veya adı ile ara..." class="w-full border rounded-lg p-2.5 text-sm mb-4" />
    <div class="space-y-3">
      ${filtered.length === 0 ? '<p class="text-center text-sm text-slate-400 py-8">Eşleşen stok kaydı bulunamadı.</p>' : ''}
      ${filtered.map(s => {
        const isCritical = s.quantity <= s.products.min_stock_level;
        return `
          <div class="border rounded-lg p-3 ${isCritical ? 'border-red-300 bg-red-50' : 'bg-white'}">
            <div class="flex justify-between items-start">
              <div>
                <span class="text-xs font-mono text-slate-500">${s.products.sku}</span>
                <h3 class="font-semibold text-sm">${s.products.name}</h3>
                <p class="text-xs text-slate-500 mt-0.5">📍 ${s.warehouses.name}</p>
              </div>
              <div class="text-right">
                <span class="text-lg font-bold ${isCritical ? 'text-red-600' : 'text-slate-800'}">${s.quantity}</span>
                <span class="text-xs text-slate-500 block">${s.products.unit}</span>
              </div>
            </div>
            ${isCritical ? `<div class="mt-2 text-xs text-red-700 font-medium">⚠️ Kritik stok seviyesi! (Eşik: ${s.products.min_stock_level})</div>` : ''}
          </div>
        `;
      }).join('')}
    </div>
  `;

  const input = document.getElementById('searchInput');
  input.oninput = (e) => {
    searchQuery = e.target.value;
    renderStocks(container);
    const updatedInput = document.getElementById('searchInput');
    updatedInput.focus();
    updatedInput.setSelectionRange(searchQuery.length, searchQuery.length);
  };
}

function renderOperationForm(container, isManager) {
  container.innerHTML = `
    <div id="opMsg" class="hidden mb-4 p-3 text-sm rounded border"></div>
    <form id="opForm" class="space-y-4">
      <div>
        <label class="block text-sm font-medium mb-1">İşlem Türü</label>
        <select id="opType" class="w-full border rounded p-2.5 text-sm bg-white">
          <option value="giris">Stok Girişi</option>
          <option value="cikis">Stok Çıkışı</option>
          <option value="transfer">Depolar Arası Transfer</option>
          <option value="sayim_duzeltme">Sayım / Düzeltme ${isManager ? '' : '(Sadece Sorumlu)'}</option>
        </select>
      </div>

      <div>
        <label class="block text-sm font-medium mb-1">Ürün</label>
        <select id="opProduct" class="w-full border rounded p-2.5 text-sm bg-white">
          ${products.map(p => `<option value="${p.id}">${p.sku} - ${p.name} (${p.unit})</option>`).join('')}
        </select>
      </div>

      <div id="sourceWhWrap" class="hidden">
        <label class="block text-sm font-medium mb-1">Kaynak Depo</label>
        <select id="opSourceWh" class="w-full border rounded p-2.5 text-sm bg-white">
          ${warehouses.map(w => `<option value="${w.id}">${w.code} - ${w.name}</option>`).join('')}
        </select>
      </div>

      <div id="targetWhWrap">
        <label class="block text-sm font-medium mb-1">Hedef Depo</label>
        <select id="opTargetWh" class="w-full border rounded p-2.5 text-sm bg-white">
          ${warehouses.map(w => `<option value="${w.id}">${w.code} - ${w.name}</option>`).join('')}
        </select>
      </div>

      <div>
        <label class="block text-sm font-medium mb-1">Miktar</label>
        <input type="number" id="opQty" min="1" required placeholder="Örn: 10" class="w-full border rounded p-2.5 text-sm" />
      </div>

      <div>
        <label class="block text-sm font-medium mb-1">Açıklama / Not</label>
        <input type="text" id="opNote" placeholder="İrsaliye no veya açıklama..." class="w-full border rounded p-2.5 text-sm" />
      </div>

      <button type="submit" id="opSubmitBtn" class="w-full bg-blue-700 text-white py-2.5 rounded font-medium hover:bg-blue-800 disabled:opacity-50">
        İşlemi Kaydet
      </button>
    </form>
  `;

  const opType = document.getElementById('opType');
  const sourceWrap = document.getElementById('sourceWhWrap');
  const targetWrap = document.getElementById('targetWhWrap');

  const updateVisibility = () => {
    const val = opType.value;
    sourceWrap.classList.toggle('hidden', val === 'giris' || val === 'sayim_duzeltme');
    targetWrap.classList.toggle('hidden', val === 'cikis');
  };
  opType.onchange = updateVisibility;
  updateVisibility();

  document.getElementById('opForm').onsubmit = async (e) => {
    e.preventDefault();
    if (isSubmitting) return; // Çift tıklama koruması
    isSubmitting = true;

    const btn = document.getElementById('opSubmitBtn');
    const msgBox = document.getElementById('opMsg');
    btn.disabled = true;
    btn.textContent = 'Kaydediliyor...';
    msgBox.classList.add('hidden');

    const type = opType.value;
    const payload = {
      p_product_id: Number(document.getElementById('opProduct').value),
      p_movement_type: type,
      p_quantity: Number(document.getElementById('opQty').value),
      p_source_warehouse_id: (type === 'cikis' || type === 'transfer') ? Number(document.getElementById('opSourceWh').value) : null,
      p_target_warehouse_id: (type === 'giris' || type === 'transfer' || type === 'sayim_duzeltme') ? Number(document.getElementById('opTargetWh').value) : null,
      p_note: document.getElementById('opNote').value
    };

    const { error } = await supabase.rpc('process_stock_movement', payload);

    isSubmitting = false;
    btn.disabled = false;
    btn.textContent = 'İşlemi Kaydet';

    if (error) {
      msgBox.className = 'mb-4 p-3 text-sm rounded border bg-red-50 text-red-700 border-red-200';
      msgBox.textContent = 'Hata: ' + error.message;
      msgBox.classList.remove('hidden');
      return;
    }

    await loadAllData();
    msgBox.className = 'mb-4 p-3 text-sm rounded border bg-green-50 text-green-700 border-green-200';
    msgBox.textContent = '✅ Stok hareketi başarıyla kaydedildi ve stoklar güncellendi.';
    msgBox.classList.remove('hidden');
    document.getElementById('opQty').value = '';
    document.getElementById('opNote').value = '';
  };
}

function renderHistory(container) {
  container.innerHTML = `
    <div class="space-y-3">
      ${movements.length === 0 ? '<p class="text-center text-sm text-slate-400 py-8">Henüz stok hareketi yok.</p>' : ''}
      ${movements.map(m => `
        <div class="border rounded-lg p-3 bg-white text-sm">
          <div class="flex justify-between items-center mb-1">
            <span class="font-semibold uppercase text-xs px-2 py-0.5 rounded bg-slate-100">${m.movement_type}</span>
            <span class="text-xs text-slate-400">${new Date(m.created_at).toLocaleString('tr-TR')}</span>
          </div>
          <p class="font-medium">${m.products?.name} — <strong>${m.quantity} ${m.products?.unit}</strong></p>
          <p class="text-xs text-slate-500 mt-1">
            ${m.source ? `Çıkış: ${m.source.name}` : ''}
            ${m.source && m.target ? ' → ' : ''}
            ${m.target ? `Hedef: ${m.target.name}` : ''}
          </p>
          <p class="text-xs text-slate-400 mt-1">👤 ${m.profiles?.full_name || 'Bilinmiyor'} ${m.note ? `• 📝 ${m.note}` : ''}</p>
        </div>
      `).join('')}
    </div>
  `;
}

function renderAddProduct(container) {
  container.innerHTML = `
    <div class="mb-6">
      <h2 class="font-semibold text-base mb-1">Yeni Ürün Kartı Tanımla</h2>
      <p class="text-xs text-slate-500 mb-4">Yalnızca Depo Sorumlusu yeni ürün ekleyebilir.</p>

      <div id="prodMsg" class="hidden mb-4 p-3 text-sm rounded border"></div>

      <form id="addProdForm" class="space-y-3">
        <div>
          <label class="block text-sm font-medium mb-1">Ürün Kodu (SKU)</label>
          <input type="text" id="prodSku" required placeholder="Örn: URN-1005" class="w-full border rounded p-2.5 text-sm uppercase" />
        </div>

        <div>
          <label class="block text-sm font-medium mb-1">Ürün Adı</label>
          <input type="text" id="prodName" required placeholder="Örn: Alüminyum Profil 2m" class="w-full border rounded p-2.5 text-sm" />
        </div>

        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class="block text-sm font-medium mb-1">Ölçü Birimi</label>
            <select id="prodUnit" class="w-full border rounded p-2.5 text-sm bg-white">
              <option value="adet">adet</option>
              <option value="koli">koli</option>
              <option value="kg">kg</option>
              <option value="litre">litre</option>
              <option value="metre">metre</option>
            </select>
          </div>

          <div>
            <label class="block text-sm font-medium mb-1">Kritik Stok Eşiği</label>
            <input type="number" id="prodMin" min="0" value="10" required class="w-full border rounded p-2.5 text-sm" />
          </div>
        </div>

        <button type="submit" id="prodSubmitBtn" class="w-full bg-blue-700 text-white py-2.5 rounded font-medium hover:bg-blue-800 disabled:opacity-50">
          Ürünü Kaydet
        </button>
      </form>
    </div>

    <div class="border-t pt-4">
      <h3 class="font-semibold text-sm text-slate-700 mb-3">Kayıtlı Ürün Kartları (${products.length})</h3>
      <div class="space-y-2">
        ${products.map(p => `
          <div class="border rounded-lg p-2.5 bg-slate-50 flex justify-between items-center text-sm">
            <div>
              <span class="text-xs font-mono text-slate-500">${p.sku}</span>
              <p class="font-medium">${p.name}</p>
            </div>
            <div class="text-right text-xs text-slate-500">
              <span class="block font-semibold text-slate-700">${p.unit}</span>
              <span>Eşik: ${p.min_stock_level}</span>
            </div>
          </div>
        `).join('')}
      </div>
    </div>
  `;

  document.getElementById('addProdForm').onsubmit = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;
    isSubmitting = true;

    const btn = document.getElementById('prodSubmitBtn');
    const msgBox = document.getElementById('prodMsg');
    btn.disabled = true;
    btn.textContent = 'Kaydediliyor...';
    msgBox.classList.add('hidden');

    const sku = document.getElementById('prodSku').value.trim().toUpperCase();
    const name = document.getElementById('prodName').value.trim();
    const unit = document.getElementById('prodUnit').value;
    const min_stock_level = Number(document.getElementById('prodMin').value);

    const { error } = await supabase
      .from('products')
      .insert([{ sku, name, unit, min_stock_level }]);

    isSubmitting = false;
    btn.disabled = false;
    btn.textContent = 'Ürünü Kaydet';

    if (error) {
      msgBox.className = 'mb-4 p-3 text-sm rounded border bg-red-50 text-red-700 border-red-200';
      if (error.code === '23505') {
        msgBox.textContent = 'Hata: Bu ürün kodu (SKU) sistemde zaten kayıtlı!';
      } else if (error.code === '42501') {
        msgBox.textContent = 'Hata: Yeni ürün eklemek için Depo Sorumlusu yetkisi gereklidir.';
      } else {
        msgBox.textContent = 'Hata: ' + error.message;
      }
      msgBox.classList.remove('hidden');
      return;
    }

    await loadAllData();
    renderAddProduct(container);

    const newMsgBox = document.getElementById('prodMsg');
    newMsgBox.className = 'mb-4 p-3 text-sm rounded border bg-green-50 text-green-700 border-green-200';
    newMsgBox.textContent = `✅ "${sku} - ${name}" eklendi. "İşlem Yap" sekmesinden ilk stok girişini yapabilirsiniz.`;
    newMsgBox.classList.remove('hidden');
  };
}

init();
