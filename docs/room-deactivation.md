# Ngung su dung phong, giu nguyen lich su

## Quyet dinh nghiep vu

- Ngung su dung la chuyen trang thai phong sang khong hoat dong, khong phai xoa phong.
- Tat ca lich da co duoc giu nguyen trong bang `bookings`, ke ca lich da huy.
- Lich sap toi da duoc xac nhan van dien ra nhu lich cu. Khong tu dong huy, chuyen phong hay sua lich khi phong ngung.
- Khong cho tao lich moi hoac doi gio lich trong phong da ngung. Doi gio tao mot ban ghi lich moi nen cung bi chan.
- Phong ngung van hien trong danh sach phong va lich su de nhan vien tra cuu, nhung khong xuat hien trong lua chon dat moi.
- Thao tac ngung phong can xac nhan; API tu kiem tra trang thai va phan hoi loi neu phong da ngung.

## Man hinh

```mermaid
flowchart TD
  A[Man Phong hop] --> B{Trang thai phong}
  B -->|Dang hoat dong| C[Hien nut Ngung su dung]
  B -->|Da ngung| D[Hien nhan Da ngung, khong co nut dat]
  C --> E[Hop xac nhan: lich hien tai va lich sap toi van duoc giu]
  E -->|Huy| A
  E -->|Xac nhan| F[PATCH ngung phong]
  F -->|Thanh cong| D
  F -->|Loi| G[Hien loi, giu trang thai cu]
  A --> H[Xem lich su]
  H --> I[Danh sach lich, gom ca lich da huy]
  J[Man Dat phong] --> K[Chi hien phong dang hoat dong]
```

## Du lieu

- `rooms.is_active`: so nguyen `1` neu dang hoat dong, `0` neu da ngung; mac dinh `1` cho du lieu cu.
- `bookings`: giu nguyen schema va moi ban ghi hien co. `cancelled_at` tiep tuc danh dau lich da huy; khong xoa dong.
- Lich su phong duoc truy van tu `bookings` ket hop `rooms`, khong tao ban sao lich su de tranh mat dong bo.

```mermaid
erDiagram
  ROOMS ||--o{ BOOKINGS : "giu lich su"
  ROOMS {
    integer id PK
    string name
    integer capacity
    integer is_active
  }
  BOOKINGS {
    integer id PK
    integer room_id FK
    string owner
    string title
    string date
    string start_time
    string end_time
    string cancelled_at "NULL neu chua huy"
  }
```

## API

| Method va duong dan | Hanh vi |
|---|---|
| `GET /api/rooms` | Tra tat ca phong kem `isActive`; khong loai phong ngung khoi danh sach quan tri. |
| `PATCH /api/rooms/:id/deactivate` | Chuyen phong sang ngung hoat dong; khong sua/xoa bookings; tra `404` neu khong ton tai. |
| `GET /api/bookings?roomId=:id&includeCancelled=true` | Tra toan bo lich cua mot phong, bao gom lich da huy. |
| `POST /api/bookings` | Tu choi bang `409` neu phong khong ton tai hoac da ngung. |
| `PATCH /api/bookings/:id/reschedule` | Tu choi bang `409` neu phong cua lich da ngung. |

```mermaid
sequenceDiagram
  actor N as Nhan vien
  participant UI as Giao dien
  participant API as API
  participant DB as SQLite
  N->>UI: Chon Ngung su dung
  UI->>N: Neu ro lich cu/lich sap toi van duoc giu; hoi xac nhan
  alt Nhan vien huy
    N-->>UI: Huy
  else Nhan vien xac nhan
    N->>UI: Xac nhan ngung
    UI->>API: PATCH /api/rooms/:id/deactivate
    API->>DB: UPDATE rooms SET is_active = 0
    Note over API,DB: Khong cap nhat hay xoa bookings
    DB-->>API: So dong duoc cap nhat
    API-->>UI: 200 va phong da ngung
    UI-->>N: Hien trang thai Da ngung
  end
  N->>UI: Mo lich su phong
  UI->>API: GET /api/bookings?roomId=:id&includeCancelled=true
  API->>DB: SELECT bookings, khong loc cancelled_at
  DB-->>UI: Lich dang co va lich da huy
```

## Ba cach thu pha

1. Goi `POST /api/bookings` truc tiep voi `roomId` cua phong da ngung: phai nhan `409`; khong co dong lich moi.
2. Ngung phong, tai lai trang: phong van hien `Da ngung`; khong xuat hien trong form dat.
3. Thu tao lich bang UI hoac doi gio lich cu o phong da ngung: khong the chon phong; API van phai tu choi neu bi goi truc tiep.

Kiem tra them lich su phong phai van co ca lich chua huy va da huy sau thao tac ngung.
