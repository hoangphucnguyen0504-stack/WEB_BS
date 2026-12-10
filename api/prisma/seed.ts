import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { randomBytes } from 'node:crypto';

const db = new PrismaClient();

async function main() {
  // 1. Vehicle types
  const vehicleTypes = [
    { code: 'CAR', name: 'Ô tô' },
    { code: 'MOTORBIKE', name: 'Xe máy' },
  ];
  for (const vt of vehicleTypes) {
    await db.vehicleType.upsert({ where: { code: vt.code }, update: { name: vt.name }, create: vt });
  }

  // 2. Provinces & Codes
  const provinces = [
    { name: 'TP. Hồ Chí Minh', slug: 'tp-ho-chi-minh', region: 'NAM', sortOrder: 1, codes: ['50', '51', '52', '53', '54', '55', '56', '57', '58', '59', '41'] },
    { name: 'Hà Nội', slug: 'ha-noi', region: 'BAC', sortOrder: 2, codes: ['29', '30', '31', '32', '33', '40'] },
    { name: 'Đà Nẵng', slug: 'da-nang', region: 'TRUNG', sortOrder: 3, codes: ['43'] },
    { name: 'Hải Phòng', slug: 'hai-phong', region: 'BAC', sortOrder: 4, codes: ['15', '16'] },
    { name: 'Bình Dương', slug: 'binh-duong', region: 'NAM', sortOrder: 5, codes: ['61'] },
    { name: 'Đồng Nai', slug: 'dong-nai', region: 'NAM', sortOrder: 6, codes: ['39', '60'] },
    { name: 'Cần Thơ', slug: 'can-tho', region: 'NAM', sortOrder: 7, codes: ['65'] },
    { name: 'Khánh Hòa', slug: 'khanh-hoa', region: 'TRUNG', sortOrder: 8, codes: ['79'] },
    { name: 'Quảng Ninh', slug: 'quang-ninh', region: 'BAC', sortOrder: 9, codes: ['14'] },
    { name: 'Nghệ An', slug: 'nghe-an', region: 'TRUNG', sortOrder: 10, codes: ['37'] },
    { name: 'Thanh Hóa', slug: 'thanh-hoa', region: 'TRUNG', sortOrder: 11, codes: ['36'] },
    { name: 'Bắc Ninh', slug: 'bac-ninh', region: 'BAC', sortOrder: 12, codes: ['99'] },
  ];
  for (const p of provinces) {
    const prov = await db.province.upsert({
      where: { slug: p.slug },
      update: { name: p.name, region: p.region, sortOrder: p.sortOrder },
      create: { name: p.name, slug: p.slug, region: p.region, sortOrder: p.sortOrder },
    });
    for (const code of p.codes) {
      await db.provinceCode.upsert({
        where: { code },
        update: { provinceId: prov.id },
        create: { provinceId: prov.id, code },
      });
    }
  }

  // 3. Classification rules
  const rules = [
    { slug: 'ngu-quy', name: 'Ngũ quý', pattern: '(\\d)\\1{4}$', description: '5 số cuối giống nhau hoàn toàn', priority: 100 },
    { slug: 'tu-quy', name: 'Tứ quý', pattern: '(\\d)\\1{3}', description: '4 số giống nhau liên tiếp', priority: 90 },
    { slug: 'tam-hoa', name: 'Tam hoa', pattern: '(\\d)\\1{2}', description: '3 số giống nhau liên tiếp', priority: 80 },
    { slug: 'sanh-tien', name: 'Sảnh tiến', pattern: 'SEQUENCE_ASC_3', description: 'Dãy số tăng tiến liên tiếp', priority: 75 },
    { slug: 'sanh-lui', name: 'Sảnh lùi', pattern: 'SEQUENCE_DESC_3', description: 'Dãy số giảm dần liên tiếp', priority: 70 },
    { slug: 'so-ganh', name: 'Số gánh', pattern: 'PALINDROME_ABXBA', description: 'Cấu trúc cân đối ABxBA', priority: 65 },
    { slug: 'so-doi-xung', name: 'Số đối xứng', pattern: 'PALINDROME_5', description: '5 số đối xứng qua tâm', priority: 64 },
    { slug: 'so-lap', name: 'Số lặp', pattern: 'REPEAT_PAIR', description: 'Lặp cặp số AB.AB', priority: 60 },
    { slug: 'lap-kep', name: 'Lặp kép', pattern: 'AABB', description: 'Cặp số lặp kép AA.BB', priority: 58 },
    { slug: 'loc-phat', name: 'Lộc phát', pattern: '68$', description: 'Đuôi 68 - Lộc phát', priority: 55 },
    { slug: 'phat-loc', name: 'Phát lộc', pattern: '86$', description: 'Đuôi 86 - Phát lộc', priority: 54 },
    { slug: 'than-tai', name: 'Thần tài', pattern: '(39|79)$', description: 'Đuôi 39, 79 - Thần tài nhỏ/lớn', priority: 52 },
    { slug: 'ong-dia', name: 'Ông địa', pattern: '(38|78)$', description: 'Đuôi 38, 78 - Ông địa nhỏ/lớn', priority: 50 },
    { slug: 'nam-sinh', name: 'Năm sinh', pattern: '(19[5-9]\\d|20[0-2]\\d)$', description: 'Đuôi trùng năm sinh 1950–2029', priority: 45 },
    { slug: 'so-tron', name: 'Số tròn', pattern: '000$', description: 'Đuôi tròn trăm/nghìn', priority: 40 },
  ];
  for (const r of rules) {
    await db.plateClassificationRule.upsert({ where: { slug: r.slug }, update: r, create: r });
    await db.plateCategory.upsert({ where: { slug: r.slug }, update: { name: r.name }, create: { slug: r.slug, name: r.name } });
  }

  // 4. Feng Shui Rules
  const fsRules = [
    { key: 'digit_1', category: 'DIGIT', title: 'Số 1 - Nhất', element: 'THUY', weight: 7, description: 'Biểu trưng cho sự khởi đầu, độc tôn và vững vàng.' },
    { key: 'digit_2', category: 'DIGIT', title: 'Số 2 - Nhị', element: 'THO', weight: 7, description: 'Cân bằng, song hỷ, tượng trưng cho sự hài hòa.' },
    { key: 'digit_3', category: 'DIGIT', title: 'Số 3 - Tam', element: 'MOC', weight: 8, description: 'Vững như kiềng ba chân, tượng trưng tài trí và phát triển.' },
    { key: 'digit_4', category: 'DIGIT', title: 'Số 4 - Tứ', element: 'MOC', weight: 5, description: 'Bốn mùa tuần hoàn, mang tính ổn định theo quan niệm dân gian.' },
    { key: 'digit_5', category: 'DIGIT', title: 'Số 5 - Ngũ', element: 'THO', weight: 8, description: 'Trung tâm ngũ hành, cân bằng và phúc lộc.' },
    { key: 'digit_6', category: 'DIGIT', title: 'Số 6 - Lục', element: 'KIM', weight: 9, description: 'Đọc gần âm Lộc, tượng trưng cho thuận lợi và hanh thông.' },
    { key: 'digit_7', category: 'DIGIT', title: 'Số 7 - Thất', element: 'KIM', weight: 6, description: 'Sức mạnh tinh thần và sự bứt phá.' },
    { key: 'digit_8', category: 'DIGIT', title: 'Số 8 - Bát', element: 'THO', weight: 10, description: 'Đọc gần âm Phát, biểu tượng phát triển và thịnh vượng.' },
    { key: 'digit_9', category: 'DIGIT', title: 'Số 9 - Cửu', element: 'HOA', weight: 10, description: 'Trường cửu, viên mãn và bền vững lâu dài.' },
    { key: 'pair_68', category: 'PAIR', title: 'Cặp 68 - Lộc Phát', element: 'KIM', weight: 10, description: 'Cặp số dân gian ưa chuộng mang ý nghĩa lộc phát song hành.' },
    { key: 'pair_86', category: 'PAIR', title: 'Cặp 86 - Phát Lộc', element: 'THO', weight: 10, description: 'Cặp số mang hàm ý phát triển đi cùng tài lộc.' },
    { key: 'pair_79', category: 'PAIR', title: 'Cặp 79 - Thần Tài Lớn', element: 'HOA', weight: 9, description: 'Cặp số Thần Tài lớn theo quan niệm dân gian.' },
    { key: 'pair_39', category: 'PAIR', title: 'Cặp 39 - Thần Tài Nhỏ', element: 'HOA', weight: 9, description: 'Cặp số Thần Tài nhỏ mang ý nghĩa may mắn trong kinh doanh.' },
    { key: 'pair_38', category: 'PAIR', title: 'Cặp 38 - Ông Địa Nhỏ', element: 'THO', weight: 8, description: 'Cặp số Ông Địa nhỏ gắn với sự bình an, thổ địa.' },
    { key: 'pair_78', category: 'PAIR', title: 'Cặp 78 - Ông Địa Lớn', element: 'THO', weight: 8, description: 'Cặp số Ông Địa lớn theo quan niệm truyền thống.' },
  ];
  for (const rule of fsRules) {
    await db.fengShuiRule.upsert({ where: { key: rule.key }, update: rule, create: rule });
  }

  // 5. Roles & Permissions
  const allPerms = [
    'dashboard.read', 'plates.read', 'plates.create', 'plates.update', 'plates.delete',
    'plates.import', 'plates.export', 'categories.read', 'categories.create', 'categories.update',
    'categories.delete', 'consultations.read', 'consultations.update', 'customers.read',
    'customers.manage', 'posts.read', 'posts.create', 'posts.update', 'posts.publish', 'posts.delete', 'banners.read',
    'banners.create', 'banners.update', 'transactions.read', 'transactions.create',
    'transactions.update', 'payments.manage', 'settings.manage', 'branches.manage',
    'notifications.read', 'roles.read', 'roles.manage', 'users.read', 'users.manage',
  ];
  for (const key of allPerms) {
    await db.permission.upsert({ where: { key }, update: {}, create: { key } });
  }
  const defaultRoles = [
    { slug: 'super-admin', name: 'Super Admin', perms: allPerms },
    { slug: 'admin', name: 'Quản trị viên', perms: allPerms.filter(p => !p.startsWith('roles.')) },
    { slug: 'manager', name: 'Quản lý', perms: ['dashboard.read', 'plates.read', 'plates.create', 'plates.update', 'consultations.read', 'consultations.update', 'customers.read', 'customers.manage', 'transactions.read', 'transactions.create', 'transactions.update', 'notifications.read'] },
    { slug: 'sales', name: 'Nhân viên kinh doanh', perms: ['dashboard.read', 'plates.read', 'consultations.read', 'consultations.update', 'customers.read', 'customers.manage', 'transactions.read', 'transactions.create', 'notifications.read'] },
    { slug: 'inventory', name: 'Quản lý kho biển số', perms: ['dashboard.read', 'plates.read', 'plates.create', 'plates.update', 'plates.import', 'plates.export', 'categories.read', 'categories.create', 'categories.update'] },
    { slug: 'accountant', name: 'Kế toán', perms: ['dashboard.read', 'transactions.read', 'transactions.update', 'payments.manage', 'notifications.read'] },
    { slug: 'content', name: 'Nhân viên nội dung', perms: ['dashboard.read', 'posts.read', 'posts.create', 'posts.update', 'posts.publish', 'banners.read', 'banners.create', 'banners.update'] },
    { slug: 'customer', name: 'Khách hàng', perms: [] },
  ];
  for (const r of defaultRoles) {
    const role = await db.role.upsert({ where: { slug: r.slug }, update: { name: r.name }, create: { slug: r.slug, name: r.name } });
    for (const pKey of r.perms) {
      const perm = await db.permission.findUnique({ where: { key: pKey } });
      if (perm) {
        await db.rolePermission.upsert({
          where: { roleId_permissionId: { roleId: role.id, permissionId: perm.id } },
          update: {},
          create: { roleId: role.id, permissionId: perm.id },
        });
      }
    }
  }

  // 6. Default Menus
  if ((await db.menu.count()) === 0) {
    await db.menu.createMany({
      data: [
        { label: 'Trang chủ', href: '/', location: 'HEADER', sortOrder: 1 },
        { label: 'Kho biển số', href: '/plates', location: 'HEADER', sortOrder: 2 },
        { label: 'Biển ô tô', href: '/plates?vehicleType=CAR', location: 'HEADER', sortOrder: 3 },
        { label: 'Biển xe máy', href: '/plates?vehicleType=MOTORBIKE', location: 'HEADER', sortOrder: 4 },
        { label: 'Biển VIP', href: '/plates?vip=true', location: 'HEADER', sortOrder: 5 },
        { label: 'Phong thủy', href: '/phong-thuy', location: 'HEADER', sortOrder: 6 },
        { label: 'Tin tức', href: '/news', location: 'HEADER', sortOrder: 7 },
        { label: 'Biển số đã giao dịch', href: '/bien-so-da-giao-dich', location: 'HEADER', sortOrder: 8 },
      ],
    });
  }

  // 7. Default Branches
  if ((await db.branch.count()) === 0) {
    await db.branch.createMany({
      data: [
        { name: 'Chi nhánh TP. Hồ Chí Minh', address: '128 Nguyễn Thị Minh Khai, Quận 3, TP. Hồ Chí Minh', hotline: '0901 888 686', email: 'hcm@khobiensodep.local', zalo: '0901888686', hours: '08:00 – 20:00 (T2 – CN)', sortOrder: 1 },
        { name: 'Chi nhánh Hà Nội', address: '66 Trần Thái Tông, Cầu Giấy, Hà Nội', hotline: '0902 686 888', email: 'hn@khobiensodep.local', zalo: '0902686888', hours: '08:00 – 19:30 (T2 – T7)', sortOrder: 2 },
      ],
    });
  }

  // 8. Default Homepage Sections
  const sections = [
    { key: 'banner', title: 'Banner nổi bật', sortOrder: 1, visible: true },
    { key: 'search', title: 'Tìm kiếm biển số nhanh', sortOrder: 2, visible: true },
    { key: 'categories', title: 'Danh mục biển số đẹp', sortOrder: 3, visible: true },
    { key: 'vip', title: 'Biển số VIP tuyển chọn', sortOrder: 4, visible: true },
    { key: 'latest', title: 'Biển số mới cập nhật', sortOrder: 5, visible: true },
    { key: 'process', title: 'Quy trình tư vấn & hỗ trợ', sortOrder: 6, visible: true },
    { key: 'branches', title: 'Hệ thống chi nhánh', sortOrder: 7, visible: true },
    { key: 'consultation', title: 'Đặt tìm biển theo yêu cầu', sortOrder: 8, visible: true },
  ];
    for (const s of sections) {
      await db.homepageSection.upsert({ where: { key: s.key }, update: {}, create: s });
    }

  // 8b. Default Post Categories & Starter Articles (only if empty)
  if ((await db.postCategory.count()) === 0) {
    await db.postCategory.createMany({
      data: [
        { slug: 'thu-tuc-phap-ly', name: 'Thủ tục & Pháp lý', description: 'Hướng dẫn định danh biển số, sang tên và quy định hiện hành.', sortOrder: 1 },
        { slug: 'phong-thuy-bien-so', name: 'Phong thủy biển số', description: 'Kiến thức tham khảo về ngũ hành, ý nghĩa con số và cặp số đẹp.', sortOrder: 2 },
        { slug: 'dau-gia-bien-so', name: 'Đấu giá biển số', description: 'Tin tức lịch đấu giá và kinh nghiệm tham khảo.', sortOrder: 3 },
        { slug: 'kien-thuc-bien-dep', name: 'Kiến thức biển đẹp', description: 'Phân loại ngũ quý, tứ quý, lộc phát, sảnh tiến và số gánh.', sortOrder: 4 },
      ],
    });
  }
  if ((await db.post.count()) === 0) {
    const cats = await db.postCategory.findMany();
    const bySlug = new Map(cats.map((c) => [c.slug, c.id]));
    const now = new Date();
    const starterPosts = [
      {
        slug: 'huong-dan-thu-tuc-dinh-danh-va-sang-ten-bien-so-trung-dau-gia',
        title: 'Hướng dẫn thủ tục định danh và sang tên biển số trúng đấu giá cần biết',
        excerpt: 'Tổng hợp hồ sơ pháp lý, thời hạn đăng ký gắn biển và lưu ý quan trọng khi chuyển nhượng xe gắn biển trúng đấu giá theo quy định hiện hành.',
        content: '<h2>1. Hồ sơ cần chuẩn bị khi làm thủ tục</h2><p>Chủ xe cần chuẩn bị giấy tờ tùy thân định danh, giấy xác nhận kết quả trúng đấu giá (nếu có), hóa đơn điện tử và chứng từ lệ phí trước bạ hợp lệ.</p><div class="postTableWrap"><table><thead><tr><th>Bước</th><th>Nội dung thực hiện</th><th>Lưu ý</th></tr></thead><tbody><tr><td>01</td><td>Kiểm tra điều kiện pháp lý hồ sơ</td><td>Đối chiếu số khung, số máy và thông tin chủ sở hữu</td></tr><tr><td>02</td><td>Kê khai trực tuyến trên Cổng Dịch vụ công</td><td>Điền chính xác mã hồ sơ và địa bàn đăng ký</td></tr><tr><td>03</td><td>Nộp lệ phí &amp; nhận biển số định danh</td><td>Lưu giữ giấy hẹn trả đăng ký xe bản gốc</td></tr></tbody></table></div><blockquote><p>Mọi thủ tục sang tên, định danh được thực hiện theo quy định của cơ quan đăng ký xe có thẩm quyền.</p></blockquote><p>Xem thêm danh mục <a href="/plates">biển số đang tuyển chọn</a> hoặc gửi yêu cầu tại trang <a href="/lien-he">Liên hệ tư vấn</a>.</p>',
        tags: 'định danh, sang tên, thủ tục',
        authorName: 'Ban Biên Tập Pháp Lý',
        categoryId: bySlug.get('thu-tuc-phap-ly') ?? null,
        status: 'PUBLISHED' as const,
        published: true,
        featured: true,
        sortOrder: 0,
        views: 128,
        publishedAt: now,
      },
      {
        slug: 'cach-xem-y-nghia-cap-so-68-86-va-ngu-hanh-bien-so-xe',
        title: 'Giải mã ý nghĩa cặp số 68, 86 và cách chọn biển số hài hòa ngũ hành',
        excerpt: 'Tìm hiểu quan niệm dân gian về cặp số Lộc Phát, cách tính số nút và đối chiếu ngũ hành tham khảo trước khi lựa chọn biển số.',
        content: '<h2>Vì sao cặp số 68 – 86 được ưa chuộng?</h2><p>Trong văn hóa Á Đông, số 6 (Lục) và số 8 (Bát) thường được liên hệ với âm đọc Lộc Phát, tượng trưng cho sự hanh thông và bền vững.</p><h3>Lưu ý khi tra cứu phong thủy</h3><ul><li>Cân bằng tổng số nút và nhịp điệu dãy 5 số cuối.</li><li>Kết hợp yếu tố âm dương hài hòa theo mệnh ngũ hành.</li><li>Chỉ xem thông tin phong thủy như góc nhìn tham khảo văn hóa.</li></ul><p>Bạn có thể thử tính trực tiếp tại công cụ <a href="/phong-thuy">Tra cứu phong thủy biển số</a>.</p>',
        tags: 'lộc phát, phong thủy, ngũ hành',
        authorName: 'Chuyên Mục Phong Thủy',
        categoryId: bySlug.get('phong-thuy-bien-so') ?? null,
        status: 'PUBLISHED' as const,
        published: true,
        featured: false,
        sortOrder: 1,
        views: 94,
        publishedAt: new Date(now.getTime() - 86_400_000),
      },
      {
        slug: 'kinh-nghiem-theo-doi-lich-dau-gia-bien-so-o-to-xe-may',
        title: 'Kinh nghiệm theo dõi lịch đấu giá và định giá biển số ô tô, xe máy',
        excerpt: 'Những tiêu chí phân tích độ hiếm, đầu số tỉnh thành và dãy số sảnh tiến – tứ quý giúp bạn chủ động ngân sách phù hợp.',
        content: '<h2>Tiêu chí đánh giá giá trị một biển số đẹp</h2><p>Giá trị thị trường của một biển số phụ thuộc vào cấu trúc dãy số (ngũ quý, tứ quý, sảnh tiến, tam hoa), đầu số địa phương như 51 (TP.HCM), 29–30 (Hà Nội) và tính dễ nhớ.</p><p>Khám phá thêm bộ sưu tập <a href="/plates?vip=true">Biển số VIP tuyển chọn</a> và <a href="/tin-dang">Tin đăng nổi bật</a>.</p>',
        tags: 'đấu giá, biển vip, định giá',
        authorName: 'Ban Biên Tập Thị Trường',
        categoryId: bySlug.get('dau-gia-bien-so') ?? null,
        status: 'PUBLISHED' as const,
        published: true,
        featured: false,
        sortOrder: 2,
        views: 76,
        publishedAt: new Date(now.getTime() - 172_800_000),
      },
      {
        slug: 'phan-biet-bien-ngu-quy-tu-quy-sanh-tien-va-so-ganh',
        title: 'Phân biệt nhanh biển Ngũ quý, Tứ quý, Sảnh tiến và Số gánh cho người mới',
        excerpt: 'Cẩm nang nhận diện các nhóm biển số đẹp phổ biến nhất trên thị trường ô tô và xe máy tại Việt Nam.',
        content: '<h2>Các nhóm biển số đẹp phổ biến</h2><ul><li><strong>Ngũ quý:</strong> 5 chữ số cuối giống nhau (ví dụ 888.88, 999.99).</li><li><strong>Tứ quý:</strong> 4 chữ số giống nhau liền kề.</li><li><strong>Sảnh tiến:</strong> Dãy số tăng dần liên tiếp như 567.89 hoặc 123.45.</li><li><strong>Số gánh:</strong> Dãy số đối xứng cân bằng như 123.21.</li></ul>',
        tags: 'ngũ quý, tứ quý, sảnh tiến',
        authorName: 'Ban Biên Tập',
        categoryId: bySlug.get('kien-thuc-bien-dep') ?? null,
        status: 'PUBLISHED' as const,
        published: true,
        featured: false,
        sortOrder: 3,
        views: 61,
        publishedAt: new Date(now.getTime() - 259_200_000),
      },
    ];
    for (const sp of starterPosts) {
      await db.post.upsert({ where: { slug: sp.slug }, update: {}, create: sp });
    }
  }

  // 9. Sample Plates (Synthetic Dev Data)
  const samplePlates = [
    { number: '51K-888.88', provinceCode: '51', province: 'TP. Hồ Chí Minh', vehicleType: 'CAR', price: '2680000000', originalPrice: '2850000000', vip: true, featured: true, cats: ['ngu-quy', 'so-lap'] },
    { number: '30K-999.99', provinceCode: '30', province: 'Hà Nội', vehicleType: 'CAR', price: '3150000000', vip: true, featured: true, cats: ['ngu-quy'] },
    { number: '51K-688.88', provinceCode: '51', province: 'TP. Hồ Chí Minh', vehicleType: 'CAR', price: '1150000000', vip: true, featured: true, cats: ['tu-quy'] },
    { number: '30L-567.89', provinceCode: '30', province: 'Hà Nội', vehicleType: 'CAR', price: '980000000', vip: true, featured: false, cats: ['sanh-tien'] },
    { number: '43A-686.68', provinceCode: '43', province: 'Đà Nẵng', vehicleType: 'CAR', price: '420000000', vip: false, featured: true, cats: ['loc-phat', 'so-lap'] },
    { number: '61K-123.21', provinceCode: '61', province: 'Bình Dương', vehicleType: 'CAR', price: '290000000', vip: false, featured: false, cats: ['so-ganh', 'so-doi-xung'] },
    { number: '59T1-797.79', provinceCode: '59', province: 'TP. Hồ Chí Minh', vehicleType: 'MOTORBIKE', price: '185000000', vip: true, featured: true, cats: ['than-tai', 'so-lap'] },
    { number: '29B1-668.68', provinceCode: '29', province: 'Hà Nội', vehicleType: 'MOTORBIKE', price: '145000000', vip: false, featured: true, cats: ['loc-phat'] },
  ];
  for (const sp of samplePlates) {
    const normalizedNumber = sp.number.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
    const digits = (normalizedNumber.match(/\d/g) || []).join('');
    const sum = [...digits].reduce((a, b) => a + Number(b), 0);
    const slug = `${sp.provinceCode}-${normalizedNumber}`.toLowerCase();
    const exists = await db.licensePlate.findUnique({ where: { slug } });
    if (!exists) {
      const catRows = await db.plateCategory.findMany({ where: { slug: { in: sp.cats } } });
      await db.licensePlate.create({
        data: {
          slug,
          sku: `KBS-${randomBytes(4).toString('hex').toUpperCase()}`,
          number: sp.number,
          normalizedNumber,
          series: digits.slice(-3),
          digitSum: sum,
          digitKnots: sum % 10,
          provinceCode: sp.provinceCode,
          province: sp.province,
          vehicleType: sp.vehicleType,
          price: sp.price,
          originalPrice: sp.originalPrice,
          published: true,
          vip: sp.vip,
          featured: sp.featured,
          status: 'AVAILABLE',
          description: `Biển số ${sp.number} thuộc ${sp.province}, được tuyển chọn và hỗ trợ tư vấn thủ tục theo quy định hiện hành.`,
          categories: { create: catRows.map(c => ({ categoryId: c.id })) },
        },
      });
    }
  }

  // 10. Ensure RBAC Permissions & attach to existing super-admin role
  const permKeys = [
    'dashboard.read',
    'plates.read', 'plates.create', 'plates.update', 'plates.delete', 'plates.import', 'plates.export',
    'listings.read', 'listings.create', 'listings.update', 'listings.publish', 'listings.delete',
    'categories.read', 'categories.create', 'categories.update', 'categories.delete',
    'consultations.read', 'consultations.update',
    'customers.read', 'customers.manage',
    'posts.read', 'posts.create', 'posts.update', 'posts.publish', 'posts.delete',
    'banners.read', 'banners.create', 'banners.update', 'banners.delete',
    'transactions.read', 'transactions.create', 'transactions.update',
    'roles.read', 'roles.manage',
    'users.read', 'users.manage',
  ];
  const superRole = await db.role.findUnique({ where: { slug: 'super-admin' }, select: { id: true } });
  for (const key of permKeys) {
    const p = await db.permission.upsert({ where: { key }, update: {}, create: { key } });
    if (superRole) {
      await db.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: superRole.id, permissionId: p.id } },
        update: {},
        create: { roleId: superRole.id, permissionId: p.id },
      });
    }
  }

  console.log('Seed dữ liệu phát triển hoàn tất.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
