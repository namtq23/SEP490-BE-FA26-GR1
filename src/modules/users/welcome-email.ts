const esc = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

/** Email chào mừng gửi cho người dùng mới; HTML nội tuyến, an toàn cho email client. */
export function renderWelcomeEmail(params: {
  fullName: string;
  email: string;
  password: string;
  loginUrl: string;
}): string {
  const { fullName, email, password, loginUrl } = params;
  return `<!doctype html>
<html lang="vi">
  <body style="margin:0;padding:0;background:#f3f4f6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f4f6;padding:32px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e5e7eb;">
            <tr>
              <td style="background:#1f2937;padding:24px 32px;">
                <div style="font-size:18px;font-weight:700;color:#ffffff;">BBK Travel</div>
              </td>
            </tr>
            <tr>
              <td style="padding:32px;">
                <p style="margin:0 0 8px;font-size:20px;font-weight:700;color:#111827;">Chào mừng bạn!</p>
                <p style="margin:0 0 24px;font-size:15px;line-height:1.6;color:#374151;">
                  Xin chào <strong>${esc(fullName)}</strong>, tài khoản của bạn đã được tạo trên hệ thống
                  BBK Travel. Dưới đây là thông tin đăng nhập của bạn.
                </p>
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:8px;">
                  <tr>
                    <td style="padding:12px 16px;color:#6b7280;font-size:13px;">Email đăng nhập</td>
                    <td style="padding:12px 16px;color:#111827;font-size:14px;font-weight:600;">${esc(email)}</td>
                  </tr>
                  <tr>
                    <td style="padding:12px 16px;color:#6b7280;font-size:13px;border-top:1px solid #e5e7eb;">Mật khẩu tạm</td>
                    <td style="padding:12px 16px;color:#111827;font-size:14px;font-weight:600;border-top:1px solid #e5e7eb;">${esc(password)}</td>
                  </tr>
                </table>
                <p style="margin:20px 0 24px;font-size:14px;line-height:1.6;color:#374151;">
                  Vì bảo mật, hãy đăng nhập và đổi mật khẩu ngay sau lần đăng nhập đầu tiên.
                </p>
                <a href="${esc(loginUrl)}" style="display:inline-block;background:#2563eb;color:#ffffff;text-decoration:none;font-size:15px;font-weight:600;padding:12px 24px;border-radius:8px;">Đăng nhập ngay</a>
              </td>
            </tr>
            <tr>
              <td style="padding:20px 32px;background:#f9fafb;color:#9ca3af;font-size:12px;line-height:1.6;">
                Email này được gửi tự động, vui lòng không trả lời. Nếu bạn không yêu cầu tài khoản này, hãy liên hệ quản trị viên.
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}
