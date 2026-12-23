
require('dotenv').config();

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const nodemailer = require('nodemailer');
const { createClient } = require('@supabase/supabase-js');

const required = [
  'SUPABASE_URL',
  'SUPABASE_PUBLISHABLE_KEY',
  'SUPABASE_SECRET_KEY',
  'APP_URL',
  'ADMIN_EMAIL'
];

const missing = required.filter(key => !process.env[key]);

if (missing.length) {
  console.error('Missing environment variables:', missing.join(', '));
  process.exit(1);
}

const smtpConfigured = [
  'SMTP_HOST',
  'SMTP_PORT',
  'SMTP_USER',
  'SMTP_PASS'
].every(key => process.env[key]);

if (!process.env.RESEND_API_KEY && !smtpConfigured) {
  console.error('Configure RESEND_API_KEY or all SMTP_* settings.');
  process.exit(1);
}

const app = express();

app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use(helmet());

const allowedOrigins = process.env.APP_URL
  .split(',')
  .map(value => {
    try {
      return new URL(value.trim()).origin;
    } catch {
      return null;
    }
  })
  .filter(Boolean);

allowedOrigins.push(
  'http://localhost:5500',
  'http://127.0.0.1:5500'
);

app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.includes(origin)) {
      return callback(null, true);
    }

    return callback(new Error('Origin not allowed by CORS'));
  },
  methods: ['GET', 'POST', 'PATCH', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));

app.use(express.json({ limit: '30kb' }));

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 100,
  standardHeaders: 'draft-7',
  legacyHeaders: false
});

app.use('/api', apiLimiter);

const admin = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SECRET_KEY,
  {
    auth: {
      persistSession: false,
      autoRefreshToken: false
    }
  }
);

const publicClient = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_PUBLISHABLE_KEY,
  {
    auth: {
      persistSession: false,
      autoRefreshToken: false
    }
  }
);

const mailer = smtpConfigured
  ? nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT),
      secure: process.env.SMTP_SECURE === 'true',
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS
      },
      connectionTimeout: 15000,
      greetingTimeout: 15000,
      socketTimeout: 20000
    })
  : null;

const clean = value =>
  typeof value === 'string' ? value.trim() : '';

const validEmail = email =>
  /^\S+@\S+\.\S+$/.test(email);

const escapeHtml = value =>
  String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[character]));

const profileFields = [
  'name',
  'phone',
  'dob',
  'level',
  'organization',
  'goal'
];

function safeProfile(row) {
  return {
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
  };
}

async function sendMail({ to, subject, text, html }) {
  if (process.env.RESEND_API_KEY) {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from: process.env.EMAIL_FROM || 'ECV Edu Center <contact@ecv.edu.vn>',
        to: [to],
        subject,
        text,
        html
      })
    });
    const result = await response.json().catch(() => null);

    if (!response.ok) {
      const message = result?.message || result?.error ||
        `Email API returned HTTP ${response.status}`;
      const error = new Error(String(message).slice(0, 200));
      error.code = 'RESEND_API_ERROR';
      error.responseCode = response.status;
      error.command = 'HTTPS POST';
      throw error;
    }

    return result;
  }

  return mailer.sendMail({
    from: `ECV Edu Center <${process.env.SMTP_USER}>`,
    to,
    subject,
    text,
    html
  });
}

function logMailFailure(context, error) {
  const message = error instanceof Error ? error.message : 'Unknown mail error';
  const safeMessage = message
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[redacted email]')
    .slice(0, 200);

  console.error(context, {
    code: error?.code || 'UNKNOWN',
    responseCode: error?.responseCode || null,
    command: error?.command || null,
    message: safeMessage
  });
}

if (!process.env.RESEND_API_KEY && mailer) {
  mailer.verify()
    .then(() => console.info('SMTP connection verified'))
    .catch(error => logMailFailure('SMTP verification failed', error));
}

async function getUser(req) {
  const token = (req.headers.authorization || '')
    .replace(/^Bearer\s+/i, '');

  if (!token) {
    throw new Error('Vui lòng đăng nhập lại.');
  }

  const { data, error } = await admin.auth.getUser(token);

  if (error || !data.user) {
    throw new Error('Phiên đăng nhập hết hạn.');
  }

  return data.user;
}

function emailStatus(results) {
  return results.every(result => result.status === 'fulfilled');
}

// HEALTH CHECK

app.get('/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'ECV Student API',
    timestamp: new Date().toISOString()
  });
});

// CHECK MAIL CONNECTION

app.post('/api/register', async (req, res) => {
  let createdUserId;

  try {
    const body = req.body || {};

    const profile = Object.fromEntries(
      profileFields.map(key => [key, clean(body[key])])
    );

    const email = clean(body.email).toLowerCase();

    const password =
      typeof body.password === 'string' ? body.password : '';

    if (
      !profile.name ||
      profile.name.length < 2 ||
      !validEmail(email) ||
      !profile.phone ||
      !profile.dob ||
      !profile.level ||
      !profile.organization ||
      !profile.goal ||
      password.length < 8 ||
      body.consent !== true
    ) {
      return res.status(400).json({
        error: 'Vui lòng nhập đầy đủ thông tin và mật khẩu tối thiểu 8 ký tự.'
      });
    }

    const { data: created, error: createError } =
      await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: {
          name: profile.name
        }
      });

    if (createError) {
      return res.status(400).json({
        error: createError.message.includes('already')
          ? 'Email này đã được đăng ký.'
          : 'Không thể tạo tài khoản.'
      });
    }

    createdUserId = created.user.id;

    const { data: row, error: profileError } =
      await admin.from('student_profiles')
        .insert({
          id: createdUserId,
          email,
          ...profile,
          consent: true
        })
        .select()
        .single();

    if (profileError) throw profileError;

    const { data: signed, error: signError } =
      await publicClient.auth.signInWithPassword({
        email,
        password
      });

    if (signError || !signed.session) {
      throw signError || new Error('Cannot create session.');
    }

    const details = profileFields.map(key => `
      <tr>
        <th align="left">${escapeHtml(key)}</th>
        <td>${escapeHtml(profile[key])}</td>
      </tr>
    `).join('');

    const results = await Promise.allSettled([
      sendMail({
        to: process.env.ADMIN_EMAIL,
        subject: 'Đăng ký học viên mới - ECV Edu Center',
        html: `
          <h2>Đăng ký học viên mới</h2>
          <p>Email: ${escapeHtml(email)}</p>
          <table border="1" cellpadding="8">${details}</table>
        `
      }),
      sendMail({
        to: email,
        subject: 'ECV Edu Center xác nhận đăng ký tài khoản',
        text: `Xin chào ${profile.name},

ECV Edu Center đã tiếp nhận đăng ký tài khoản của bạn.

Ngôn Ngữ Mở Lối - Kết Nối Năm Châu

ECV Edu Center`
      })
    ]);

    const adminEmailSent = results[0].status === 'fulfilled';
    const studentEmailSent = results[1].status === 'fulfilled';

    if (!adminEmailSent) {
      logMailFailure('Admin registration notification failed', results[0].reason);
    }
    if (!studentEmailSent) {
      logMailFailure('Student registration confirmation failed', results[1].reason);
    }

    return res.status(201).json({
      ok: true,
      profile: safeProfile(row),
      accessToken: signed.session.access_token,
      emailSent: adminEmailSent && studentEmailSent,
      adminEmailSent,
      studentEmailSent
    });

  } catch (error) {
    if (createdUserId) {
      const { error: rollbackError } =
        await admin.auth.admin.deleteUser(createdUserId);

      if (rollbackError) {
        console.error('Rollback:', rollbackError.message);
      }
    }

    console.error('Register:', error.message);

    return res.status(500).json({
      error: 'Không thể hoàn tất đăng ký. Vui lòng thử lại.'
    });
  }
});

// LOGIN

app.post('/api/login', async (req, res) => {
  try {
    const email = clean(req.body?.email).toLowerCase();
    const password = req.body?.password;

    if (!validEmail(email) || typeof password !== 'string') {
      return res.status(400).json({
        error: 'Thông tin đăng nhập không hợp lệ.'
      });
    }

    const { data, error } =
      await publicClient.auth.signInWithPassword({
        email,
        password
      });

    if (error || !data.session) {
      return res.status(401).json({
        error: 'Email hoặc mật khẩu không chính xác.'
      });
    }

    let { data: row, error: profileError } =
      await admin.from('student_profiles')
        .select('*')
        .eq('id', data.user.id)
        .maybeSingle();

    if (profileError) throw profileError;

    if (!row) {
      const fallbackName = clean(data.user.user_metadata?.name);
      const { data: createdRow, error: createProfileError } =
        await admin.from('student_profiles')
          .insert({
            id: data.user.id,
            email,
            name: fallbackName || 'Học viên ECV',
            phone: '',
            dob: '1900-01-01',
            level: 'Mới bắt đầu',
            organization: '',
            goal: '',
            consent: true
          })
          .select()
          .single();

      if (createProfileError) throw createProfileError;
      row = createdRow;
    }

    return res.json({
      accessToken: data.session.access_token,
      profile: safeProfile(row)
    });

  } catch (error) {
    console.error('Login:', error.message);

    return res.status(500).json({
      error: 'Không thể đăng nhập.'
    });
  }
});

// GET PROFILE

app.get('/api/profile', async (req, res) => {
  try {
    const user = await getUser(req);

    const { data, error } =
      await admin.from('student_profiles')
        .select('*')
        .eq('id', user.id)
        .single();

    if (error) throw error;

    return res.json({
      profile: safeProfile(data)
    });

  } catch (error) {
    return res.status(401).json({
      error: error.message
    });
  }
});

// UPDATE PROFILE

app.patch('/api/profile', async (req, res) => {
  try {
    const user = await getUser(req);

    const updates = Object.fromEntries(
      profileFields.map(key => [key, clean(req.body?.[key])])
    );

    if (profileFields.some(key => !updates[key])) {
      return res.status(400).json({
        error: 'Vui lòng nhập đầy đủ hồ sơ.'
      });
    }

    updates.updated_at = new Date().toISOString();

    const { data, error } =
      await admin.from('student_profiles')
        .update(updates)
        .eq('id', user.id)
        .select()
        .single();

    if (error) throw error;

    const notificationResults = await Promise.allSettled([
      sendMail({
        to: process.env.ADMIN_EMAIL,
        subject: 'Cập nhật hồ sơ học viên - ECV',
        text: `Học viên ${data.name} vừa cập nhật hồ sơ.`
      })
    ]);
    const emailSent = emailStatus(notificationResults);
    if (!emailSent) {
      console.error('Profile update notification email failed');
    }

    return res.json({
      profile: safeProfile(data),
      emailSent
    });

  } catch (error) {
    console.error('Profile:', error.message);

    return res.status(400).json({
      error: 'Không thể cập nhật hồ sơ.'
    });
  }
});

// PASSWORD RESET

app.post('/api/password-reset', async (req, res) => {
  try {
    const email = clean(req.body?.email).toLowerCase();

    if (!validEmail(email)) {
      return res.status(400).json({
        error: 'Email không hợp lệ.'
      });
    }

    const redirectUrl = new URL(
      process.env.APP_URL.split(',')[0].trim()
    );

    const { error } =
      await publicClient.auth.resetPasswordForEmail(email, {
        redirectTo: redirectUrl.toString()
      });

    if (error) throw error;

    return res.json({
      ok: true,
      message: 'Đã gửi yêu cầu đặt lại mật khẩu.'
    });

  } catch (error) {
    console.error('Password reset:', error.message);

    return res.status(400).json({
      error: 'Chưa thể gửi liên kết đặt lại mật khẩu.'
    });
  }
});

// FREE ENGLISH CLASS REGISTRATION

app.post('/api/class-registration', async (req, res) => {
  try {
    const body = req.body || {};

    const registration = {
      name: clean(body.name),
      email: clean(body.email).toLowerCase(),
      phone: clean(body.phone),
      level: clean(body.level),
      goal: clean(body.goal)
    };

    if (
      registration.name.length < 2 ||
      !validEmail(registration.email) ||
      !registration.phone ||
      !registration.level ||
      !registration.goal ||
      body.consent !== true
    ) {
      return res.status(400).json({
        error: 'Vui lòng điền đầy đủ thông tin đăng ký.'
      });
    }

    const { data, error } = await admin
      .from('class_registrations')
      .insert({
        ...registration,
        consent: true
      })
      .select()
      .single();

    if (error) throw error;

    const results = await Promise.allSettled([
      sendMail({
        to: process.env.ADMIN_EMAIL,
        subject: 'Đăng ký English Class For Free - ECV',
        html: `
          <h2>ECV nhận được đăng ký lớp học miễn phí</h2>
          <p>Họ tên: ${escapeHtml(registration.name)}</p>
          <p>Email: ${escapeHtml(registration.email)}</p>
          <p>Điện thoại: ${escapeHtml(registration.phone)}</p>
          <p>Trình độ ngoại ngữ: ${escapeHtml(registration.level)}</p>
          <p>Mục tiêu: ${escapeHtml(registration.goal)}</p>
        `
      }),
      sendMail({
        to: registration.email,
        subject: 'ECV xác nhận đăng ký English Class For Free',
        text: `Xin chào ${registration.name},

ECV Edu Center đã tiếp nhận đăng ký tham gia English Class For Free của bạn.

Thông tin chương trình sẽ được gửi đến bạn theo thông tin đăng ký.

ECV Edu Center
Ngôn Ngữ Mở Lối - Kết Nối Năm Châu`
      })
    ]);

    return res.status(201).json({
      ok: true,
      message: 'Đăng ký thành công!',
      registrationId: data.id,
      emailSent: emailStatus(results)
    });

  } catch (error) {
    console.error('Class registration:', error.message);

    return res.status(500).json({
      error: 'Không thể gửi đăng ký. Vui lòng thử lại.'
    });
  }
});

// GLOBAL ERROR HANDLER

app.use((error, _req, res, _next) => {
  console.error('Server error:', error.message);

  if (error.message === 'Origin not allowed by CORS') {
    return res.status(403).json({
      error: 'Website không được phép truy cập API.'
    });
  }

  return res.status(500).json({
    error: 'Đã xảy ra lỗi hệ thống.'
  });
});

const port = process.env.PORT || 3000;

app.listen(port, () => {
  console.log(`ECV API listening on port ${port}`);
});
