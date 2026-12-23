import { fault } from './http.js';

/** Sends a sign-in code through Brevo. The local preview prints it in its own window instead. */
export async function sendCode(email, code) {
  const key = process.env.BREVO_API_KEY, from = process.env.MAIL_FROM;
  if (process.env.LOCAL_PREVIEW && !key) {
    console.log(`\n  Нэвтрэх код (${email}): ${code}\n`);
    return;
  }
  if (!key || !from) throw fault(503, 'UNCONFIGURED', 'И-мэйл илгээх үйлчилгээг тохируулаагүй байна.');
  const warning = 'Код 10 минут хүчинтэй. Кодоо хэнд ч бүү хэлээрэй. Баг танаас хэзээ ч асуухгүй.';
  const ignore = 'Та код хүсээгүй бол энэ захидлыг үл тоогоорой.';
  const response = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': key, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      sender: { name: 'ХөрсӨрх', email: from },
      to: [{ email }],
      subject: `ХөрсӨрх нэвтрэх код: ${code}`,
      textContent: `Таны ХөрсӨрх нэвтрэх код: ${code}\n\n${warning}\n\n${ignore}`,
      htmlContent: `<div style="font:16px/1.5 sans-serif;color:#193b2a"><p>Таны ХөрсӨрх нэвтрэх код:</p>
        <p style="font-size:32px;font-weight:700;letter-spacing:6px;margin:12px 0">${code}</p><p>${warning}</p><p style="color:#5b6a60">${ignore}</p></div>`
    }),
    redirect: 'error',
    signal: AbortSignal.timeout(8000)
  }).catch(() => null);
  if (!response?.ok) {
    console.error('MAIL', response?.status ?? 'no answer');
    throw fault(502, 'MAIL', 'Кодыг илгээж чадсангүй. Хаягаа шалгаад дахин оролдоно уу.');
  }
}
