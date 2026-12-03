import { Link, useLocation } from 'react-router-dom'
import { ArrowLeft, ShieldCheck, FileText } from 'lucide-react'
import type { ReactNode } from 'react'

type LegalDocument = 'terms' | 'privacy'

const documents: Record<LegalDocument, { title: string; intro: string }> = {
  terms: {
    title: 'Điều khoản sử dụng',
    intro: 'Các quy định khi bạn sử dụng Monify để quản lý thu chi, ngân sách, mục tiêu và công nợ cá nhân.',
  },
  privacy: {
    title: 'Chính sách quyền riêng tư',
    intro: 'Chính sách này giải thích cách Monify thu thập, sử dụng, lưu trữ và bảo vệ dữ liệu cá nhân của bạn.',
  },
}

export function LegalPage({ document }: { document: LegalDocument }) {
  const location = useLocation()
  const copy = documents[document]
  const isPrivacy = document === 'privacy'

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 dark:bg-[#0b0f19] dark:text-slate-200">
      <header className="border-b border-slate-200/80 bg-white/90 dark:border-white/10 dark:bg-[#101624]/90">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-4 sm:px-6">
          <Link to="/" className="flex items-center gap-2 font-bold text-slate-900 dark:text-white">
            <img src="/monify-mark.svg" alt="Monify" className="h-8 w-8" />
            <span>Monify</span>
          </Link>
          <Link to={location.state?.from || '/login'} className="inline-flex items-center gap-2 text-sm font-medium text-teal-700 hover:text-teal-600 dark:text-teal-300">
            <ArrowLeft className="h-4 w-4" /> Quay lại
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 py-10 sm:px-6 sm:py-14">
        <div className="mb-8 rounded-2xl border border-teal-100 bg-teal-50 p-6 dark:border-teal-900/50 dark:bg-teal-950/30">
          <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl bg-teal-600 text-white">
            {isPrivacy ? <ShieldCheck className="h-6 w-6" /> : <FileText className="h-6 w-6" />}
          </div>
          <p className="mb-2 text-sm font-semibold uppercase tracking-wider text-teal-700 dark:text-teal-300">Monify</p>
          <h1 className="text-3xl font-bold tracking-tight text-slate-950 dark:text-white">{copy.title}</h1>
          <p className="mt-3 leading-7 text-slate-600 dark:text-slate-300">{copy.intro}</p>
        </div>

        {isPrivacy ? <PrivacyContent /> : <TermsContent />}

        <nav className="mt-10 flex flex-wrap gap-4 border-t border-slate-200 pt-6 text-sm dark:border-white/10">
          <Link to="/terms" className="text-teal-700 hover:underline dark:text-teal-300">Điều khoản sử dụng</Link>
          <Link to="/privacy" className="text-teal-700 hover:underline dark:text-teal-300">Chính sách quyền riêng tư</Link>
        </nav>
      </main>
    </div>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section className="mb-8"><h2 className="mb-3 text-xl font-bold text-slate-950 dark:text-white">{title}</h2><div className="space-y-3 leading-7 text-slate-600 dark:text-slate-300">{children}</div></section>
}

function TermsContent() {
  return <div>
    <Section title="1. Chấp nhận điều khoản"><p>Bằng việc tạo tài khoản hoặc sử dụng Monify, bạn xác nhận đã đọc, hiểu và đồng ý với các điều khoản này. Nếu không đồng ý, vui lòng không sử dụng dịch vụ.</p></Section>
    <Section title="2. Phạm vi dịch vụ"><p>Monify cung cấp công cụ ghi chép và phân tích tài chính cá nhân, gồm giao dịch, tài khoản, ngân sách, mục tiêu và công nợ. Monify không phải ngân hàng, tổ chức tín dụng, đơn vị tư vấn đầu tư hay dịch vụ kế toán.</p></Section>
    <Section title="3. Tài khoản và trách nhiệm của bạn"><p>Bạn chịu trách nhiệm cung cấp thông tin chính xác, bảo mật mật khẩu và mọi hoạt động phát sinh từ tài khoản. Không chia sẻ tài khoản, không truy cập trái phép, không sử dụng dịch vụ cho mục đích gian lận hoặc vi phạm pháp luật.</p></Section>
    <Section title="4. Dữ liệu và tính toán"><p>Bạn giữ quyền sở hữu đối với dữ liệu mình nhập. Các số dư, báo cáo và công thức lãi trong Monify chỉ nhằm hỗ trợ theo dõi; bạn cần tự kiểm tra trước khi đưa ra quyết định tài chính hoặc thanh toán thực tế.</p></Section>
    <Section title="5. Sở hữu trí tuệ"><p>Giao diện, thương hiệu, mã nguồn và nội dung của Monify thuộc Monify hoặc bên cấp phép. Bạn được cấp quyền sử dụng cá nhân, có giới hạn và không độc quyền; không được sao chép, bán lại hoặc khai thác trái phép.</p></Section>
    <Section title="6. Tạm ngừng và chấm dứt"><p>Chúng tôi có thể tạm ngừng dịch vụ để bảo trì, bảo mật hoặc xử lý vi phạm. Bạn có thể ngừng sử dụng và yêu cầu xóa tài khoản theo các kênh hỗ trợ được cung cấp trong ứng dụng.</p></Section>
    <Section title="7. Giới hạn trách nhiệm"><p>Monify được cung cấp trên cơ sở hợp lý và có thể có thời điểm gián đoạn. Trong phạm vi pháp luật cho phép, Monify không chịu trách nhiệm cho quyết định tài chính, khoản lỗ hoặc thiệt hại phát sinh do dữ liệu bạn nhập sai, mất quyền truy cập hoặc sử dụng dịch vụ không đúng hướng dẫn.</p></Section>
    <Section title="8. Thay đổi điều khoản"><p>Chúng tôi có thể cập nhật điều khoản để phản ánh thay đổi của dịch vụ hoặc pháp luật. Phiên bản mới sẽ được đăng tại trang này; việc tiếp tục sử dụng sau ngày hiệu lực đồng nghĩa với việc bạn chấp nhận thay đổi.</p></Section>
  </div>
}

function PrivacyContent() {
  return <div>
    <Section title="1. Dữ liệu chúng tôi thu thập"><p>Monify có thể thu thập thông tin tài khoản như email, tên hiển thị và dữ liệu tài chính bạn chủ động nhập như giao dịch, tài khoản, ngân sách, mục tiêu và công nợ. Chúng tôi cũng nhận dữ liệu kỹ thuật cần thiết để duy trì bảo mật, vận hành và chẩn đoán lỗi.</p></Section>
    <Section title="2. Mục đích sử dụng"><p>Dữ liệu được dùng để cung cấp tính năng, đồng bộ dữ liệu, tạo báo cáo, bảo vệ tài khoản, hỗ trợ người dùng, cải thiện sản phẩm và tuân thủ nghĩa vụ pháp lý. Monify không bán dữ liệu cá nhân của bạn.</p></Section>
    <Section title="3. Lưu trữ và bảo vệ dữ liệu"><p>Chúng tôi áp dụng các biện pháp kỹ thuật và tổ chức phù hợp như kiểm soát truy cập, xác thực và truyền dữ liệu an toàn. Không có phương thức lưu trữ nào an toàn tuyệt đối, vì vậy bạn vẫn cần bảo vệ thiết bị và thông tin đăng nhập của mình.</p></Section>
    <Section title="4. Chia sẻ dữ liệu"><p>Monify chỉ chia sẻ dữ liệu khi cần để vận hành dịch vụ thông qua nhà cung cấp hạ tầng, khi bạn yêu cầu, khi có sự đồng ý của bạn hoặc khi pháp luật bắt buộc. Các bên cung cấp dịch vụ chỉ được xử lý dữ liệu trong phạm vi cần thiết.</p></Section>
    <Section title="5. Quyền của bạn"><p>Tùy pháp luật áp dụng, bạn có thể yêu cầu truy cập, chỉnh sửa, xuất hoặc xóa dữ liệu cá nhân; rút lại sự đồng ý hoặc phản đối một số hoạt động xử lý. Bạn có thể thực hiện qua phần cài đặt hoặc kênh hỗ trợ trong ứng dụng.</p></Section>
    <Section title="6. Cookie và lưu trữ cục bộ"><p>Monify có thể sử dụng bộ nhớ trình duyệt và cookie cần thiết để duy trì phiên đăng nhập, tùy chọn giao diện và trải nghiệm sử dụng. Bạn có thể xóa dữ liệu trình duyệt, nhưng việc này có thể khiến một số tính năng cần đăng nhập lại.</p></Section>
    <Section title="7. Trẻ em và thay đổi chính sách"><p>Dịch vụ không hướng đến trẻ em chưa đủ tuổi tự chịu trách nhiệm theo pháp luật áp dụng. Chúng tôi có thể cập nhật chính sách này và sẽ công bố phiên bản mới tại trang này.</p></Section>
  </div>
}
