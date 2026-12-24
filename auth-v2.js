/* ECV Edu Center - Auth v2
 * Configure ECV_API_BASE with your deployed backend URL.
 * No SMTP credentials or Supabase service-role key belong in this file.
 */
const localHosts = new Set(['localhost', '127.0.0.1']);
window.ECV_API_BASE = window.ECV_API_BASE || (
  localHosts.has(window.location.hostname)
    ? 'http://localhost:3000'
    : 'https://ecv-student-api.onrender.com'
);

(() => {
  const TOKEN_KEY = 'ecv_access_token_v2';
  const PROFILE_KEY = 'ecv_student_profile_v2';
  let currentProfile = null;

  const padNumber = value => String(value).padStart(2, '0');

  function getBirthDate(prefix) {
    const day = document.getElementById(`${prefix}BirthDay`)?.value;
    const month = document.getElementById(`${prefix}BirthMonth`)?.value;
    const year = document.getElementById(`${prefix}BirthYear`)?.value;
    if (!day || !month || !year) return '';
    return `${year}-${padNumber(month)}-${padNumber(day)}`;
  }

  function setBirthDate(prefix, dob) {
    const daySelect = document.getElementById(`${prefix}BirthDay`);
    const monthSelect = document.getElementById(`${prefix}BirthMonth`);
    const yearSelect = document.getElementById(`${prefix}BirthYear`);
    if (!daySelect || !monthSelect || !yearSelect) return;

    const [year = '', month = '', day = ''] = String(dob || '').split('-');
    daySelect.value = day ? String(Number(day)) : '';
    monthSelect.value = month ? String(Number(month)) : '';
    yearSelect.value = year;
  }

  function initBirthSelect(prefix) {
    const daySelect = document.getElementById(`${prefix}BirthDay`);
    const monthSelect = document.getElementById(`${prefix}BirthMonth`);
    const yearSelect = document.getElementById(`${prefix}BirthYear`);
    if (!daySelect || !monthSelect || !yearSelect) return;

    for (let day = 1; day <= 31; day++) {
      daySelect.insertAdjacentHTML('beforeend', `<option value="${day}">${day}</option>`);
    }
    for (let month = 1; month <= 12; month++) {
      monthSelect.insertAdjacentHTML('beforeend', `<option value="${month}">Tháng ${month}</option>`);
    }
    const currentYear = new Date().getFullYear();
    for (let year = currentYear; year >= currentYear - 100; year--) {
      yearSelect.insertAdjacentHTML('beforeend', `<option value="${year}">${year}</option>`);
    }

    [daySelect, monthSelect, yearSelect].forEach(select => {
      select.addEventListener('change', () => {
        const dob = getBirthDate(prefix);
        const hidden = document.getElementById(`${prefix === 'register' ? 'registerDob' : 'profileDob'}`);
        if (hidden) hidden.value = dob;
      });
    });
  }

  const api = async (path, options = {}) => {
    const token = localStorage.getItem(TOKEN_KEY);
    const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
    if (token) headers.Authorization = `Bearer ${token}`;
    let response;
    try {
      response = await fetch(`${window.ECV_API_BASE}${path}`, { ...options, headers });
    } catch (_) {
      throw new Error('Không thể kết nối máy chủ. Kiểm tra mạng hoặc thử lại sau.');
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'Không thể kết nối máy chủ. Vui lòng thử lại.');
    return data;
  };

  const setMessage = (message, isError = true) => {
    const el = document.getElementById('authMessage');
    if (!el) return;
    el.textContent = message;
    el.className = `mt-3 min-h-5 text-center text-xs font-semibold ${isError ? 'text-red-600' : 'text-ecv-green'}`;
  };

  const switchTab = tab => {
    const login = tab === 'login';
    document.getElementById('authCard')?.classList.toggle('auth-register-card', !login);
    document.getElementById('loginForm')?.classList.toggle('hidden', !login);
    document.getElementById('registerForm')?.classList.toggle('hidden', login);
    document.getElementById('resetForm')?.classList.add('hidden');
    const loginTab = document.getElementById('authLoginTab');
    const registerTab = document.getElementById('authRegisterTab');
    if (loginTab) loginTab.className = login ? 'rounded-lg py-2 text-sm font-bold bg-white text-ecv-greenDark shadow-sm' : 'rounded-lg py-2 text-sm font-bold text-gray-600';
    if (registerTab) registerTab.className = !login ? 'rounded-lg py-2 text-sm font-bold bg-white text-ecv-greenDark shadow-sm' : 'rounded-lg py-2 text-sm font-bold text-gray-600';
    setMessage('');
  };

  const showApp = profile => {
    currentProfile = profile;
    window.setLearningUser?.(profile);
    localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
    document.getElementById('authScreen')?.classList.add('hidden');
    const name = profile.name || profile.email || 'Học viên';
    const accountName = document.getElementById('accountName');
    const menuName = document.getElementById('menuStudentName');
    const menuEmail = document.getElementById('menuStudentEmail');
    if (accountName) accountName.textContent = name;
    if (menuName) menuName.textContent = name;
    if (menuEmail) menuEmail.textContent = profile.email || '';
  };

  const clearSession = () => {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(PROFILE_KEY);
    currentProfile = null;
  };

  const openReset = () => {
    document.getElementById('loginForm')?.classList.add('hidden');
    document.getElementById('registerForm')?.classList.add('hidden');
    document.getElementById('resetForm')?.classList.remove('hidden');
    setMessage('Nhập email để nhận liên kết đặt lại mật khẩu.');
    document.getElementById('resetEmail')?.focus();
  };

  window.ecvInitAuth = async function () {
    initBirthSelect('register');
    initBirthSelect('profile');
    document.getElementById('authLoginTab')?.addEventListener('click', () => switchTab('login'));
    document.getElementById('authRegisterTab')?.addEventListener('click', () => switchTab('register'));
    document.querySelectorAll('[data-password-target]').forEach(button => {
      button.addEventListener('click', () => {
        const input = document.getElementById(button.dataset.passwordTarget);
        if (!input) return;
        input.type = input.type === 'password' ? 'text' : 'password';
      });
    });
    document.getElementById('forgotPasswordBtn')?.addEventListener('click', openReset);
    document.getElementById('closeResetBtn')?.addEventListener('click', () => switchTab('login'));
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape') {
        closeAccountMenu();
        window.closeStudentProfile();
        window.closeLearningDashboard?.();
      }
    });

    document.getElementById('registerForm')?.addEventListener('submit', async event => {
      event.preventDefault();
      const submit = event.currentTarget.querySelector('[type="submit"]');
      if (submit) submit.disabled = true;
      setMessage('Đang tạo tài khoản và gửi email xác nhận...', false);
      const payload = {
        name: document.getElementById('registerName').value.trim(),
        email: document.getElementById('registerEmail').value.trim().toLowerCase(),
        phone: document.getElementById('registerPhone').value.trim(),
        dob: getBirthDate('register'),
        level: document.getElementById('registerLevel').value,
        organization: document.getElementById('registerOrganization').value.trim(),
        goal: document.getElementById('registerGoal').value.trim(),
        password: document.getElementById('registerPassword').value,
        consent: document.getElementById('registerConsent').checked
      };
      try {
        const result = await api('/api/register', { method: 'POST', body: JSON.stringify(payload) });
        if (result.accessToken) localStorage.setItem(TOKEN_KEY, result.accessToken);
        showApp(result.profile);
        document.getElementById('registerForm').reset();
        const adminEmailSent = result.adminEmailSent ?? result.emailSent;
        const studentEmailSent = result.studentEmailSent ?? result.emailSent;
        const messages = [
          'Chúc Mừng Bạn Tạo Tài Khoản Thành Công Tại ECV EDU CENTER. Chúc Bạn Học Một Ngày Vui Vẻ.'
        ];
        if (!adminEmailSent) messages.push('Email thông báo cho ECV chưa gửi được.');
        if (!studentEmailSent) messages.push('Email xác nhận cho bạn cũng chưa gửi được.');
        alert(messages.join('\n'));
      } catch (error) {
        setMessage(error.message || 'Đăng ký chưa thành công.');
      } finally {
        if (submit) submit.disabled = false;
      }
    });

    document.getElementById('loginForm')?.addEventListener('submit', async event => {
      event.preventDefault();
      const submit = event.currentTarget.querySelector('[type="submit"]');
      if (submit) submit.disabled = true;
      setMessage('Đang đăng nhập...', false);
      try {
        const result = await api('/api/login', {
          method: 'POST',
          body: JSON.stringify({
            email: document.getElementById('loginEmail').value.trim().toLowerCase(),
            password: document.getElementById('loginPassword').value
          })
        });
        localStorage.setItem(TOKEN_KEY, result.accessToken);
        showApp(result.profile);
        setMessage('');
      } catch (error) {
        setMessage(error.message || 'Email hoặc mật khẩu không chính xác.');
      } finally {
        if (submit) submit.disabled = false;
      }
    });

    document.getElementById('resetForm')?.addEventListener('submit', async event => {
      event.preventDefault();
      const submit = event.currentTarget.querySelector('[type="submit"]');
      if (submit) submit.disabled = true;
      try {
        await api('/api/password-reset', {
          method: 'POST',
          body: JSON.stringify({ email: document.getElementById('resetEmail').value.trim().toLowerCase() })
        });
        document.getElementById('resetForm').reset();
        setMessage('Nếu email tồn tại, liên kết đặt lại mật khẩu sẽ được gửi. Vui lòng kiểm tra hộp thư và Spam.', false);
      } catch (error) {
        setMessage(error.message);
      } finally {
        if (submit) submit.disabled = false;
      }
    });

    document.getElementById('profileForm')?.addEventListener('submit', async event => {
      event.preventDefault();
      const message = document.getElementById('profileMessage');
      try {
        const result = await api('/api/profile', {
          method: 'PATCH',
          body: JSON.stringify({
            name: document.getElementById('profileName').value.trim(),
            phone: document.getElementById('profilePhone').value.trim(),
            dob: getBirthDate('profile'),
            level: document.getElementById('profileLevel').value,
            organization: document.getElementById('profileOrganization').value.trim(),
            goal: document.getElementById('profileGoal').value.trim()
          })
        });
        showApp(result.profile);
        if (message) {
          message.textContent = result.emailSent
            ? 'Đã cập nhật hồ sơ học viên.'
            : 'Đã lưu hồ sơ nhưng chưa gửi được email thông báo.';
          message.className = result.emailSent
            ? 'min-h-5 text-xs font-semibold text-center text-ecv-green'
            : 'min-h-5 text-xs font-semibold text-center text-amber-700';
        }
      } catch (error) {
        if (message) {
          message.textContent = error.message;
          message.className = 'min-h-5 text-xs font-semibold text-center text-red-600';
        }
      }
    });

    try {
      if (localStorage.getItem(TOKEN_KEY)) {
        const result = await api('/api/profile');
        showApp(result.profile);
      } else {
        switchTab('login');
      }
    } catch (_) {
      clearSession();
      switchTab('login');
    }
  };

  window.ecvAutoSendUnsyncedRegistrations = function () {};
  window.ecvSendAllRegisteredData = function () {
    alert('Danh sách học viên được quản lý tập trung trong Supabase.');
  };
  window.ecvSendLastDataToGmail = function () {};

  window.toggleAccountMenu = function () {
    if (!localStorage.getItem(TOKEN_KEY)) {
      document.getElementById('authScreen')?.classList.remove('hidden');
      switchTab('login');
      return;
    }
    document.getElementById('accountMenu')?.classList.toggle('hidden');
  };
  window.closeAccountMenu = function () {
    document.getElementById('accountMenu')?.classList.add('hidden');
  };
  window.openStudentProfile = async function () {
    try {
      const { profile } = await api('/api/profile');
      currentProfile = profile;
      document.getElementById('profileAccountEmail').textContent = profile.email;
      document.getElementById('profileName').value = profile.name || '';
      document.getElementById('profilePhone').value = profile.phone || '';
      document.getElementById('profileDob').value = profile.dob || '';
      setBirthDate('profile', profile.dob || '');
      document.getElementById('profileLevel').value = profile.level || 'Mới bắt đầu';
      document.getElementById('profileOrganization').value = profile.organization || '';
      document.getElementById('profileGoal').value = profile.goal || '';
      document.getElementById('profileMessage').textContent = '';
      document.getElementById('profileBackdrop').classList.remove('hidden');
      document.getElementById('profilePanel').classList.remove('translate-x-full');
    } catch (error) {
      alert(error.message);
    }
  };
  window.closeStudentProfile = function () {
    document.getElementById('profileBackdrop')?.classList.add('hidden');
    document.getElementById('profilePanel')?.classList.add('translate-x-full');
  };
  window.logoutStudent = function () {
    clearSession();
    window.setLearningUser?.(null);
    window.closeStudentProfile();
    const accountName = document.getElementById('accountName');
    const menuName = document.getElementById('menuStudentName');
    const menuEmail = document.getElementById('menuStudentEmail');
    if (accountName) accountName.textContent = 'Tài khoản';
    if (menuName) menuName.textContent = 'Chưa đăng nhập';
    if (menuEmail) menuEmail.textContent = 'Học viên ECV Edu Center';
    document.getElementById('authScreen')?.classList.remove('hidden');
    switchTab('login');
  };
  window.showAuthScreen = function () {
    if (localStorage.getItem(TOKEN_KEY) && !confirm('Đăng xuất tài khoản hiện tại?')) return;
    window.logoutStudent();
  };
})();
