import type { AdminLocale } from "@/lib/admin-i18n";

const copy = {
  vi: {
    search: "Tìm theo tên hoặc số điện thoại",
    add: "Thêm khách",
    addTitle: "Thêm khách vãng lai",
    editTitle: "Sửa khách vãng lai",
    deleteTitle: "Xóa khách khỏi danh sách",
    deleteMessage: "Xóa {name} khỏi danh sách? Đơn đã tạo không thay đổi.",
    edit: "Sửa {name}",
    delete: "Xóa {name}",
    confirmDelete: "Xóa",
    deleting: "Đang xóa…",
    save: "Lưu",
    saving: "Đang lưu…",
    cancel: "Hủy",
    actions: "Thao tác",
    empty: "Chưa có khách vãng lai nào trong danh sách.",
    noResults: "Không có khách phù hợp.",
    loading: "Đang tải danh sách…",
    phoneExists: "Số điện thoại này đã có trong danh sách.",
    removed: "Khách này không còn trong danh sách.",
    pickerLabel: "Tìm trong danh sách",
    pickerPlaceholder: "Tên hoặc số điện thoại",
    saveFromOrder: "Lưu vào danh sách",
    creatingAccount: "Đang tạo…",
    accountPassword: "Mật khẩu",
    anotherPassword: "Tạo mã khác",
    accountEffect: "Tạo xong, khách được bỏ khỏi danh sách khách vãng lai. Đơn cũ không thay đổi.",
    accountExists: "Số này đã có tài khoản: {name}.",
    accountLocked: "Số này thuộc tài khoản đang bị khóa.",
    useAccount: "Dùng tài khoản này",
    guestChanged: "Số điện thoại của khách này vừa được đổi trong danh sách.",
    accountNameTooLong: "Tên tài khoản tối đa 150 ký tự. Hủy rồi sửa tên trên form.",
    accountCreated: "Đã tạo tài khoản",
    accountSelected: "{name} đã được chọn làm người mua.",
    passwordOnce: "Mật khẩu chỉ hiện ở đây một lần.",
    messageLabel: "Tin nhắn gửi khách",
    copyMessage: "Copy tin nhắn",
    messageCopied: "Đã copy",
    copyFailed: "Không copy được. Hãy chọn tin nhắn và copy tay.",
    continueOrder: "Tiếp tục đơn",
  },
  en: {
    search: "Search by name or phone number",
    add: "Add guest",
    addTitle: "Add guest customer",
    editTitle: "Edit guest customer",
    deleteTitle: "Remove guest from the list",
    deleteMessage: "Remove {name} from the list? Existing orders do not change.",
    edit: "Edit {name}",
    delete: "Delete {name}",
    confirmDelete: "Delete",
    deleting: "Deleting…",
    save: "Save",
    saving: "Saving…",
    cancel: "Cancel",
    actions: "Actions",
    empty: "No guest customers have been saved yet.",
    noResults: "No matching guests.",
    loading: "Loading the list…",
    phoneExists: "This phone number is already in the list.",
    removed: "This guest is no longer in the list.",
    pickerLabel: "Search the saved list",
    pickerPlaceholder: "Name or phone number",
    saveFromOrder: "Save to the list",
    creatingAccount: "Creating…",
    accountPassword: "Password",
    anotherPassword: "Generate another",
    accountEffect: "The guest then leaves the guest list. Existing orders do not change.",
    accountExists: "This number already has an account: {name}.",
    accountLocked: "This number belongs to a locked account.",
    useAccount: "Use this account",
    guestChanged: "This guest's phone number was just changed in the list.",
    accountNameTooLong:
      "An account name has at most 150 characters. Cancel and edit the name in the form.",
    accountCreated: "Account created",
    accountSelected: "{name} is now the buyer.",
    passwordOnce: "The password is shown only once.",
    messageLabel: "Message for the customer",
    copyMessage: "Copy message",
    messageCopied: "Copied",
    copyFailed: "Could not copy. Select the message and copy it.",
    continueOrder: "Continue order",
  },
} as const;

export function guestContactsCopy(locale: AdminLocale) {
  return copy[locale];
}

const accountMessage = {
  vi: {
    title: "Tài khoản Natural Farming Vietnam",
    login: "Đăng nhập",
    phone: "Số điện thoại",
    advice: "Anh/chị nên đổi mật khẩu sau khi đăng nhập.",
  },
  en: {
    title: "Natural Farming Vietnam account",
    login: "Sign in",
    phone: "Phone number",
    advice: "Please change the password after signing in.",
  },
} as const;

/** What the Admin sends the customer once their account exists. */
export function guestAccountMessage(
  { origin, phone, password }: { origin: string | null; phone: string; password: string },
  locale: AdminLocale,
) {
  const text = accountMessage[locale];
  return [
    text.title,
    ...(origin ? [`${text.login}: ${origin}`] : []),
    `${text.phone}: ${phone}`,
    `${copy[locale].accountPassword}: ${password}`,
    text.advice,
  ].join("\n");
}
