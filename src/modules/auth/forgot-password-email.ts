const esc = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

/** Email quên mật khẩu gửi link đặt lại mật khẩu; HTML nội tuyến, an toàn cho email client. */
export function renderPasswordResetEmail(params: {
  fullName: string;
  email: string;
  resetUrl: string;
}): string {
  const { fullName, email, resetUrl } = params;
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
                <p style="margin:0 0 8px;font-size:20px;font-weight:700;color:#111827;">Đặt lại mật khẩu</p>
                <p style="margin:0 0 24px;font-size:15px;line-height:1.6;color:#374151;">
                  Xin chào <strong>${esc(fullName)}</strong>, chúng tôi nhận được yêu cầu đặt lại mật khẩu
                  cho tài khoản <strong>${esc(email)}</strong>. Nhấn nút bên dưới để tạo mật khẩu mới.
                </p>
                <p style="margin:20px 0 24px;">
                  <a href="${esc(resetUrl)}" style="display:inline-block;background:#2563eb;color:#ffffff;text-decoration:none;font-size:15px;font-weight:600;padding:12px 24px;border-radius:8px;">Đặt lại mật khẩu</a>
                </p>
                <p style="margin:0 0 8px;font-size:14px;line-height:1.6;color:#374151;">
                  Liên kết có hiệu lực trong 15 phút. Nếu nút không hoạt động, hãy sao chép đường dẫn sau vào trình duyệt:
                </p>
                <p style="margin:0;font-size:12px;line-height:1.6;color:#6b7280;word-break:break-all;">${esc(resetUrl)}</p>
              </td>
            </tr>
            <tr>
              <td style="padding:20px 32px;background:#f9fafb;color:#9ca3af;font-size:12px;line-height:1.6;">
                Email này được gửi tự động, vui lòng không trả lời. Nếu bạn không yêu cầu đặt lại mật khẩu, hãy bỏ qua email này.
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}
