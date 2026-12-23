require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const nodemailer = require('nodemailer');
const { createClient } = require('@supabase/supabase-js');

const required = ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'APP_URL', 'SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'ADMIN_EMAIL'];
const missing = required.filter(key => !process.env[key]);
if (missing.length) {
  console.error(`Missing required environment variables: ${missing.join(', ')}`);
  process.exit(1);
}

const app = express();
app.use(helmet());
const allowedOrigins = process.env.APP_URL.split(',').map(value => value.trim()).filter(Boolean).map(value => {
  try { return new URL(value).origin; } catch (_) { return value; }
});
allowedOrigins.push('http://localhost:5500', 'http://127.0.0.1:5500');
app.use(cors({
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
    return callback(new Error('Origin not allowed by CORS'));
  }
}));
app.use(express.json({ limit: '30kb' }));
app.use('/api', rateLimit({ windowMs: 15 * 60 * 1000, limit: 100, standardHeaders: 'draft-7', legacyHeaders: false }));

const admin = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false }
});
const publicClient = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_ANON_KEY, {
  auth: { persistSession: false, autoRefreshToken: false }
});
const mailer = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: Number(process.env.SMTP_PORT),
  secure: Number(process.env.SMTP_PORT) === 465,
  auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
});
const clean = value => typeof value === 'string' ? value.trim() : '';
const profileFields = ['name', 'phone', 'dob', 'level', 'organization', 'goal'];
const safeProfile = row => ({
  id: row.id,
  email: row.email,
  name: row.name || '',
  phone: row.phone || '',
  dob: row.dob || '',
  level: row.level || 'Mới bắt đầu',
  organization: row.organization || '',
  goal: row.goal || '',
  created_at: row.created_at,
  updated_at: row.updated_at
});

async function sendMail({ to, subject, text, html }) {
  return mailer.sendMail({ from: `ECV Edu Center <${process.env.SMTP_USER}>`, to, subject, text, html });
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[character]));
}

async function getUser(req) {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!token) throw new Error('Vui lòng đăng nhập lại.');
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) throw new Error('Phiên đăng nhập hết hạn. Vui lòng đăng nhập lại.');
  return data.user;
}

app.get('/health', (_req, res) => res.json({ ok: true, service: 'ECV Student API' }));

app.post('/api/register', async (req, res) => {
  let createdUserId;
  try {
    const body = req.body || {};
    const profile = Object.fromEntries(profileFields.map(key => [key, clean(body[key])]));
    const email = clean(body.email).toLowerCase();
    const password = typeof body.password === 'string' ? body.password : '';
    if (!profile.name || profile.name.length < 2 || !email || !/^\S+@\S+\.\S+$/.test(email) || !profile.phone || !profile.dob || !profile.level || !profile.organization || !profile.goal || password.length < 8 || body.consent !== true) {
      return res.status(400).json({ error: 'Vui lòng nhập đầy đủ thông tin, đồng ý điều khoản và đặt mật khẩu tối thiểu 8 ký tự.' });
    }

    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { name: profile.name }
    });
    if (createError) return res.status(400).json({
      error: createError.message.includes('already') ? 'Email này đã được đăng ký.' : createError.message
    });
    createdUserId = created.user.id;

    const { data: row, error: profileError } = await admin.from('student_profiles')
      .insert({ id: createdUserId, email, ...profile, consent: true })
      .select()
      .single();
    if (profileError) throw profileError;

    const { data: signed, error: signError } = await publicClient.auth.signInWithPassword({ email, password });
    if (signError || !signed.session) throw signError || new Error('Unable to create a login session.');

    const details = profileFields.map(key => `<tr><th align="left" style="padding:8px;border:1px solid #ddd">${escapeHtml(key)}</th><td style="padding:8px;border:1px solid #ddd">${escapeHtml(profile[key])}</td></tr>`).join('');
    const mailResults = await Promise.allSettled([
      sendMail({
        to: process.env.ADMIN_EMAIL,
        subject: 'Đăng ký học viên mới - ECV Edu Center',
        html: `<h2>ECV nhận được đăng ký học viên mới</h2><table cellpadding="0" cellspacing="0">${details}<tr><th align="left" style="padding:8px;border:1px solid #ddd">Email</th><td style="padding:8px;border:1px solid #ddd">${escapeHtml(email)}</td></tr><tr><th align="left" style="padding:8px;border:1px solid #ddd">Thời gian</th><td style="padding:8px;border:1px solid #ddd">${new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}</td></tr></table>`
      }),
      sendMail({
        to: email,
        subject: 'ECV Edu Center xác nhận đăng ký tài khoản',
        text: `Xin chào ${profile.name},\n\nECV Edu Center đã tiếp nhận đăng ký tài khoản của bạn. Bạn có thể đăng nhập để truy cập bài học.\n\nECV Edu Center\nNgôn Ngữ Mở Lối - Kết Nối Năm Châu`
      })
    ]);
    const emailSent = mailResults.every(result => result.status === 'fulfilled');
    if (!emailSent) console.error('One or more registration emails failed:', mailResults.filter(result => result.status === 'rejected').map(result => result.reason?.message));
    return res.status(201).json({ profile: safeProfile(row), accessToken: signed.session.access_token, emailSent });
  } catch (error) {
    if (createdUserId) {
      const { error: deleteError } = await admin.auth.admin.deleteUser(createdUserId);
      if (deleteError) console.error('register rollback:', deleteError.message);
    }
    console.error('register:', error.message);
    return res.status(500).json({ error: 'Không thể hoàn tất đăng ký. Vui lòng thử lại sau.' });
  }
});

app.post('/api/login', async (req, res) => {
  try {
    const email = clean(req.body?.email).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const { data, error } = await publicClient.auth.signInWithPassword({ email, password });
    if (error || !data.session) return res.status(401).json({ error: 'Email hoặc mật khẩu không chính xác.' });
    const { data: row, error: profileError } = await admin.from('student_profiles').select('*').eq('id', data.user.id).single();
    if (profileError) throw profileError;
    return res.json({ accessToken: data.session.access_token, profile: safeProfile(row) });
  } catch (error) {
    console.error('login:', error.message);
    return res.status(500).json({ error: 'Không thể đăng nhập. Vui lòng thử lại.' });
  }
});

app.get('/api/profile', async (req, res) => {
  try {
    const user = await getUser(req);
    const { data, error } = await admin.from('student_profiles').select('*').eq('id', user.id).single();
    if (error) throw error;
    return res.json({ profile: safeProfile(data) });
  } catch (error) {
    return res.status(401).json({ error: error.message });
  }
});

app.patch('/api/profile', async (req, res) => {
  try {
    const user = await getUser(req);
    const updates = Object.fromEntries(profileFields.map(key => [key, clean(req.body?.[key])]));
    if (!updates.name || !updates.phone || !updates.dob || !updates.level || !updates.organization || !updates.goal) {
      return res.status(400).json({ error: 'Vui lòng nhập đầy đủ hồ sơ.' });
    }
    updates.updated_at = new Date().toISOString();
    const { data, error } = await admin.from('student_profiles').update(updates).eq('id', user.id).select().single();
    if (error) throw error;
    await sendMail({
      to: process.env.ADMIN_EMAIL,
      subject: 'Cập nhật hồ sơ học viên - ECV Edu Center',
      text: `Học viên ${data.name} (${data.email}) vừa cập nhật hồ sơ.\nSố điện thoại: ${data.phone}\nTrình độ: ${data.level}\nMục tiêu: ${data.goal}`
    });
    return res.json({ profile: safeProfile(data) });
  } catch (error) {
    console.error('profile:', error.message);
    return res.status(400).json({ error: 'Không thể cập nhật hồ sơ. Vui lòng thử lại.' });
  }
});

app.post('/api/password-reset', async (req, res) => {
  try {
    const email = clean(req.body?.email).toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(email)) return res.status(400).json({ error: 'Vui lòng nhập email hợp lệ.' });
    const redirectUrl = new URL(process.env.APP_URL.split(',')[0].trim());
    redirectUrl.pathname = `${redirectUrl.pathname.replace(/\/+$/, '')}/`;
    const { error } = await publicClient.auth.resetPasswordForEmail(email, { redirectTo: redirectUrl.toString() });
    if (error) throw error;
    return res.json({ ok: true });
  } catch (error) {
    console.error('password-reset:', error.message);
    return res.status(400).json({ error: 'Chưa thể gửi liên kết đặt lại mật khẩu. Vui lòng thử lại.' });
  }
});

const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`ECV API listening on ${port}`));
