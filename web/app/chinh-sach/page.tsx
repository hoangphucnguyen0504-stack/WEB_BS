import { SiteFooter, SiteHeader } from '../_components/SiteChrome';

export const metadata = {
  title: 'Chính sách & Điều khoản | Kho Biển Số Đẹp',
};

export default function PolicyPage() {
  return (
    <>
      <SiteHeader />
      <main id="main-content" tabIndex={-1}>
        <section className="wrap pageSection" style={{ maxWidth: '880px', display: 'grid', gap: '20px' }}>
        <div className="eyebrow">
          <span /> PHÁP LÝ &amp; MINH BẠCH
        </div>
        <h1>
          Chính sách &amp; <em>Điều khoản sử dụng</em>
        </h1>
        <article className="surfaceCard">
          <h2>1. Nguyên tắc hoạt động &amp; Pháp lý</h2>
          <p>
            Website hoạt động theo mô hình giới thiệu, tra cứu, tư vấn và hỗ trợ các giao dịch đủ điều kiện pháp lý theo quy định hiện hành. Chúng tôi không mô phỏng cổng đấu giá của cơ quan nhà nước. Mọi hình ảnh biển số trên website chỉ mang tính chất minh họa.
          </p>
        </article>
        <article className="surfaceCard">
          <h2>2. Chính sách tư vấn, đặt cọc và hoàn tiền</h2>
          <p>
            Khoản giữ chỗ hoặc đặt cọc (nếu có) chỉ được ghi nhận sau khi hồ sơ và điều kiện pháp lý của biển số đã được xác minh. Trường hợp giao dịch không đủ điều kiện tiếp tục hoặc hủy theo thỏa thuận, quy trình hoàn tiền được thực hiện và đối soát minh bạch có chứng từ lưu trữ.
          </p>
        </article>
        <article className="surfaceCard">
          <h2>3. Chính sách bảo mật thông tin</h2>
          <p>
            Thông tin cá nhân (họ tên, số điện thoại, email) chỉ được sử dụng cho mục đích liên hệ tư vấn và xử lý giao dịch theo yêu cầu của khách hàng. Dữ liệu nhạy cảm và hồ sơ nội bộ không bao giờ được công khai trên giao diện công cộng.
          </p>
        </article>
      </section>
      </main>
      <SiteFooter />
    </>
  );
}
