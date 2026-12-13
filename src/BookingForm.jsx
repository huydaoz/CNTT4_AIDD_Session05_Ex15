import {useEffect, useState} from 'react';

const empty = {roomId: '1', owner: 'Nam', title: '', date: '2026-12-16', startTime: '09:00', endTime: '10:00'};

export default function BookingForm({initialRoomId}) {
  const [rooms, setRooms] = useState([]);
  const [roomsLoading, setRoomsLoading] = useState(true);
  const [roomsError, setRoomsError] = useState('');
  const [form, setForm] = useState({...empty, roomId: initialRoomId ? String(initialRoomId) : empty.roomId});
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/api/rooms')
      .then((response) => {
        if (!response.ok) throw new Error('Không tải được danh sách phòng');
        return response.json();
      })
      .then((data) => {
        if (active) {
          const availableRooms = data.filter((room) => room.isActive);
          setRooms(availableRooms);
          setForm((current) => ({
            ...current,
            roomId: availableRooms.some((room) => String(room.id) === current.roomId)
              ? current.roomId
              : String(availableRooms[0]?.id || ''),
          }));
          setRoomsLoading(false);
        }
      })
      .catch((err) => {
        if (active) {
          setRoomsError(err.message);
          setRoomsLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const field = (name) => ({
    value: form[name],
    onChange: (event) => setForm({...form, [name]: event.target.value}),
  });

  const submit = async (event) => {
    event.preventDefault();
    setSaving(true);
    setMessage('');
    try {
      const response = await fetch('/api/bookings', {
        method: 'POST',
        headers: {'content-type': 'application/json'},
        body: JSON.stringify(form),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Không thể đặt phòng');
      setMessage('Đã đặt phòng');
    } catch (err) {
      setMessage(err.message);
    } finally {
      setSaving(false);
    }
  };

  if (roomsLoading) {
    return <p className="status-text">Đang tải danh sách phòng có thể đặt...</p>;
  }

  if (roomsError) {
    return <p className="error-text" role="alert">{roomsError}</p>;
  }

  if (rooms.length === 0) {
    return (
      <div className="empty-state">
        <p>Hiện không có phòng nào nhận đặt mới.</p>
      </div>
    );
  }

  return (
    <form onSubmit={submit}>
      <label>
        Phòng
        <select {...field('roomId')} required>
          {rooms.map((room) => <option key={room.id} value={room.id}>{room.name}</option>)}
        </select>
      </label>
      <label>Nội dung <input {...field('title')} required /></label>
      <label>Ngày <input type="date" {...field('date')} required /></label>
      <label>Từ <input type="time" {...field('startTime')} required /></label>
      <label>Đến <input type="time" {...field('endTime')} required /></label>
      <button type="submit" disabled={saving}>{saving ? 'Đang đặt...' : 'Đặt phòng'}</button>
      {message && <p className={message === 'Đã đặt phòng' ? 'success-text' : 'error-text'} role="status">{message}</p>}
    </form>
  );
}
