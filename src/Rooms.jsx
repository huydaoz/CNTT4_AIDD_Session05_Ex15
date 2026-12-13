import {useEffect, useState} from 'react';

function formatBookingTime(booking) {
  return `${booking.date} · ${booking.startTime}–${booking.endTime}`;
}

export default function Rooms({onBookRoom}) {
  const [rooms, setRooms] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [historyRoomId, setHistoryRoomId] = useState(null);
  const [historyByRoom, setHistoryByRoom] = useState({});
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const [deactivatingId, setDeactivatingId] = useState(null);

  useEffect(() => {
    let active = true;
    fetch('/api/rooms')
      .then((response) => {
        if (!response.ok) throw new Error('Không tải được danh sách phòng');
        return response.json();
      })
      .then((data) => {
        if (active) {
          setRooms(data);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (active) {
          setError(err.message);
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const deactivateRoom = async (room) => {
    const confirmed = window.confirm(
      `Ngừng sử dụng ${room.name}?\n\n` +
      'Phòng sẽ không nhận lịch mới. Mọi lịch đã có, kể cả lịch sắp tới và lịch đã hủy, ' +
      'được giữ nguyên để tra cứu; lịch sắp tới vẫn diễn ra theo lịch hiện tại. ' +
      'Bạn có chắc chắn muốn tiếp tục?',
    );
    if (!confirmed) return;

    setDeactivatingId(room.id);
    setError('');
    try {
      const response = await fetch(`/api/rooms/${room.id}/deactivate`, {method: 'PATCH'});
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Không thể ngừng sử dụng phòng');
      setRooms((current) =>
        current.map((item) => (item.id === room.id ? {...item, isActive: false} : item)),
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setDeactivatingId(null);
    }
  };

  const toggleHistory = async (roomId) => {
    if (historyRoomId === roomId) {
      setHistoryRoomId(null);
      return;
    }
    setHistoryRoomId(roomId);
    setHistoryError('');
    if (historyByRoom[roomId]) return;

    setHistoryLoading(true);
    try {
      const response = await fetch(`/api/bookings?roomId=${roomId}&includeCancelled=true`);
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Không tải được lịch sử phòng');
      setHistoryByRoom((current) => ({...current, [roomId]: result}));
    } catch (err) {
      setHistoryError(err.message);
    } finally {
      setHistoryLoading(false);
    }
  };

  if (loading) {
    return <p className="status-text">Đang tải danh sách phòng...</p>;
  }

  if (error && rooms.length === 0) {
    return <p className="error-text">{error}</p>;
  }

  if (rooms.length === 0) {
    return (
      <div className="empty-state">
        <p>Chưa có phòng họp nào.</p>
      </div>
    );
  }

  return (
    <section aria-label="Danh sách phòng họp">
      <p className="rooms-subtitle">Chọn phòng họp phù hợp và đặt lịch nhanh chóng</p>
      {error && <p className="error-text" role="alert">{error}</p>}
      <div className="room-grid">
        {rooms.map((room) => {
          const isShowingHistory = historyRoomId === room.id;
          const history = historyByRoom[room.id] || [];

          return (
            <article key={room.id} className={room.isActive ? 'room-card' : 'room-card room-card-inactive'}>
              <div className="room-card-info">
                <div className="room-heading">
                  <h2 className="room-name">{room.name}</h2>
                  {!room.isActive && <span className="room-status">Đã ngừng hoạt động</span>}
                </div>
                <p className="room-capacity">Sức chứa: {room.capacity} người</p>
              </div>
              <div className="room-actions">
                {room.isActive ? (
                  <>
                    <button
                      type="button"
                      className="btn-primary room-book-btn"
                      onClick={() => onBookRoom(room.id)}
                    >
                      Đặt phòng này
                    </button>
                    <button
                      type="button"
                      className="btn-danger"
                      disabled={deactivatingId === room.id}
                      onClick={() => deactivateRoom(room)}
                    >
                      {deactivatingId === room.id ? 'Đang ngừng...' : 'Ngừng sử dụng phòng'}
                    </button>
                  </>
                ) : (
                  <p className="room-inactive-note">Không thể đặt phòng mới</p>
                )}
                <button
                  type="button"
                  className="btn-secondary"
                  aria-expanded={isShowingHistory}
                  onClick={() => toggleHistory(room.id)}
                >
                  {isShowingHistory ? 'Ẩn lịch sử' : 'Xem lịch sử'}
                </button>
              </div>
              {isShowingHistory && (
                <div className="room-history">
                  <h3>Lịch sử đặt phòng</h3>
                  {historyLoading ? (
                    <p className="status-text">Đang tải lịch sử...</p>
                  ) : historyError ? (
                    <p className="error-text" role="alert">{historyError}</p>
                  ) : history.length === 0 ? (
                    <p className="status-text">Phòng chưa có lịch đặt nào.</p>
                  ) : (
                    <ul className="room-history-list">
                      {history.map((booking) => (
                        <li key={booking.id}>
                          <span className="room-history-title">{booking.title}</span>
                          <span>{formatBookingTime(booking)} · {booking.owner}</span>
                          {booking.cancelledAt && <span className="booking-cancelled">Đã hủy</span>}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
