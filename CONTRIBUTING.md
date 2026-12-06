# Contributing to Vietnam Weather Dashboard / Hướng dẫn Đóng góp Dự án

*Read this in [English](#english) or [Tiếng Việt](#tiếng-việt).*

---

## Tiếng Việt

Cảm ơn bạn đã quan tâm và đóng góp cho dự án **Vietnam Weather Dashboard**! Mọi đóng góp từ sửa lỗi, tối ưu hiệu năng vẽ D3.js, bổ sung bản dịch cho đến thêm biểu đồ phân tích mới đều được hoan nghênh.

### 1. Kiến trúc & Công nghệ sử dụng
* **Công nghệ lõi:** Thuần HTML5, CSS3 và Vanilla JavaScript (ES6+) kết hợp thư viện **D3.js v7** (không dùng bundler hay framework ngoài).
* **Đồng bộ trạng thái:** Toàn bộ biểu đồ lắng nghe bộ điều phối trung tâm `DashSync` (`js/dashboardSync.js`) để đồng bộ khoảng thời gian, mùa/quý, thành phố và vùng chọn brush.
* **Đa ngôn ngữ (i18n):** Tiếng Anh là ngôn ngữ gốc trong mã nguồn; bản dịch tiếng Việt được quản lý tự động qua `js/i18n.js`.

### 2. Quy trình đóng góp (Pull Request)
1. **Fork & Clone** repository về máy cá nhân.
2. **Chạy qua máy chủ cục bộ (Local Server)** (ví dụ: VS Code Live Server hoặc `python3 -m http.server 8000`) để tránh lỗi CORS khi tải dữ liệu CSV/JSON.
3. **Tạo nhánh (branch) mới** từ `main`:
   * `feat/<mo-ta-ngan>` cho tính năng hoặc biểu đồ mới
   * `fix/<mo-ta-ngan>` cho việc sửa lỗi hoặc tối ưu tốc độ
   * `docs/<mo-ta-ngan>` cho cập nhật tài liệu
4. **Kiểm tra kỹ thay đổi** trên cả 2 chế độ ngôn ngữ **Tiếng Anh** và **Tiếng Việt**, đảm bảo không phát sinh lỗi trong Console.
5. **Tạo Pull Request (PR)** kèm mô tả ngắn gọn nội dung và lý do thay đổi.

### 3. Quy chuẩn Code & Hiệu năng
* **Thuần Vanilla JS:** Không cài thêm thư viện bên ngoài ngoài D3.js.
* **Tối ưu DOM & SVG:** Hạn chế xóa toàn bộ DOM (`innerHTML = ""` hoặc `.selectAll("*").remove()`) khi người dùng kéo brush hoặc đổi bộ lọc liên tục. Ưu tiên cập nhật phần tử hiện có qua D3 `.join()` và dùng biến cấu hình `DASH_ANIM` (`js/utils.js`) cho hiệu ứng chuyển động.
* **Tương thích dịch thuật (`i18n`):** Gắn thuộc tính `data-i18n-skip="true"` cho các thẻ chứa số liệu động hoặc nhãn không cần dịch, đồng thời bổ sung từ vựng giao diện mới vào `js/i18n.js`.
* **Định dạng code:** Sử dụng thụt lề 4 khoảng trắng (4 spaces) cho JavaScript và CSS.

### 4. Quy ước đặt tên Commit
Sử dụng tiền tố rõ ràng cho mỗi commit:
* `feat: thêm biểu đồ so sánh hoa gió`
* `fix: khắc phục lag khi kéo brush ở biểu đồ tương quan`
* `perf: tối ưu gom nhóm MutationObserver trong i18n`
* `docs: cập nhật hướng dẫn đóng góp song ngữ`

## English

Thank you for your interest in contributing to the **Vietnam Weather Dashboard** project! Whether you are fixing a bug, optimizing D3.js rendering performance, improving translations, or adding a new visualization, your contributions are welcome.

### 1. Project Architecture & Tech Stack
* **Core Stack:** Pure HTML5, CSS3, and Vanilla JavaScript (ES6+) with **D3.js v7** (no build tools or external UI frameworks).
* **State Synchronization:** All charts listen to the centralized `DashSync` store (`js/dashboardSync.js`) for time range, season/quarter, city selection, and brush conditions.
* **Internationalization (i18n):** English is the default language in source code; Vietnamese translations are managed via `js/i18n.js`.

### 2. Development Workflow
1. **Fork & Clone** the repository to your local machine.
2. **Run a local server** (e.g., VS Code Live Server or `python3 -m http.server 8000`) to avoid CORS issues when loading CSV/JSON datasets.
3. **Create a new branch** from `main`:
   * `feat/<short-description>` for new features or charts
   * `fix/<short-description>` for bug fixes or performance improvements
   * `docs/<short-description>` for documentation updates
4. **Test your changes** thoroughly across both **English** and **Vietnamese** modes and verify that no console errors appear.
5. **Submit a Pull Request (PR)** with a clear description of what changed and why.

### 3. Coding & Performance Guidelines
* **Vanilla JS Only:** Keep the project zero-dependency aside from D3.js.
* **DOM & SVG Performance:** Avoid wiping out entire containers (`innerHTML = ""` or `.selectAll("*").remove()`) on frequent interactions like brushing or filtering. Prefer updating existing elements via D3 `.join()` and using `DASH_ANIM` (`js/utils.js`) for transitions.
* **i18n Compatibility:** Wrap dynamic numbers or non-translatable labels with `data-i18n-skip="true"`, and add any new UI strings to `js/i18n.js`.
* **Formatting:** Use 4-space indentation for JavaScript and CSS.

### 4. Commit Message Convention
Follow a clean, readable commit format:
* `feat: add wind rose comparison view`
* `fix: prevent brush lag on correlation scatter plot`
* `perf: optimize i18n mutation observer batching`
* `docs: update bilingual contributing guide`

---

