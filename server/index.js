import {createServer} from 'node:http';
import {db} from './db.js';

const send = (response, status, body) => {
  response.writeHead(status, {'content-type': 'application/json; charset=utf-8'});
  response.end(JSON.stringify(body));
};

const readJson = async (request) => {
  let raw = '';
  for await (const chunk of request) raw += chunk;
  return JSON.parse(raw);
};

const BOOKING_SELECT = `
  SELECT b.id, b.room_id AS roomId, r.name AS roomName, b.owner, b.title,
         b.date, b.start_time AS startTime, b.end_time AS endTime, b.cancelled_at AS cancelledAt,
         r.is_active AS roomIsActive
  FROM bookings b
  JOIN rooms r ON r.id = b.room_id
`;

const server = createServer(async (request, response) => {
  const url = new URL(request.url, 'http://localhost');
  if (request.method === 'GET' && url.pathname === '/api/rooms') {
    const rooms = db
      .prepare('SELECT id, name, capacity, is_active AS isActive FROM rooms ORDER BY id')
      .all()
      .map((room) => ({...room, isActive: Boolean(room.isActive)}));
    return send(response, 200, rooms);
  }
  const deactivateMatch = url.pathname.match(/^\/api\/rooms\/(\d+)\/deactivate$/);
  if (request.method === 'PATCH' && deactivateMatch) {
    const id = Number(deactivateMatch[1]);
    const room = db.prepare('SELECT id FROM rooms WHERE id = ?').get(id);
    if (!room) {
      return send(response, 404, {error: 'Không tìm thấy phòng'});
    }
    db.prepare('UPDATE rooms SET is_active = 0 WHERE id = ?').run(id);
    return send(response, 200, {ok: true, roomId: id});
  }
  if (request.method === 'GET' && url.pathname === '/api/bookings') {
    const owner = url.searchParams.get('owner');
    const roomIdParam = url.searchParams.get('roomId');
    const includeCancelled = url.searchParams.get('includeCancelled') === 'true';
    const filters = [];
    const params = [];
    if (owner) {
      filters.push('b.owner = ?');
      params.push(owner);
    }
    if (roomIdParam !== null) {
      const roomId = Number(roomIdParam);
      if (!Number.isInteger(roomId) || roomId < 1) {
        return send(response, 400, {error: 'Thông tin chưa hợp lệ'});
      }
      filters.push('b.room_id = ?');
      params.push(roomId);
    }
    if (!includeCancelled) {
      filters.push('b.cancelled_at IS NULL');
    }
    const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
    const rows = db
      .prepare(`${BOOKING_SELECT} ${where} ORDER BY b.date ASC, b.start_time ASC`)
      .all(...params);
    return send(response, 200, rows);
  }
  if (request.method === 'POST' && url.pathname === '/api/bookings') {
    let body;
    try {
      body = await readJson(request);
    } catch {
      return send(response, 400, {error: 'Thông tin chưa hợp lệ'});
    }
    const {roomId: roomIdValue, owner, title, date, startTime, endTime} = body || {};
    const roomId = Number(roomIdValue);
    if (!Number.isInteger(roomId) || roomId < 1 || !owner || !title || !date || !startTime || !endTime || endTime <= startTime) {
      return send(response, 400, {error: 'Thông tin chưa hợp lệ'});
    }
    const room = db.prepare('SELECT is_active AS isActive FROM rooms WHERE id = ?').get(roomId);
    if (!room || !room.isActive) {
      return send(response, 409, {error: 'Phòng không tồn tại hoặc đã ngừng hoạt động'});
    }
    const clash = db
      .prepare('SELECT id FROM bookings WHERE room_id = ? AND date = ? AND cancelled_at IS NULL AND start_time < ? AND end_time > ?')
      .get(roomId, date, endTime, startTime);
    if (clash) return send(response, 409, {error: 'Phòng đã có người đặt trong giờ này'});
    const result = db.prepare(`
      INSERT INTO bookings (room_id, owner, title, date, start_time, end_time)
      SELECT ?, ?, ?, ?, ?, ? WHERE EXISTS (
        SELECT 1 FROM rooms WHERE id = ? AND is_active = 1
      )
    `).run(roomId, owner, title, date, startTime, endTime, roomId);
    if (result.changes === 0) {
      return send(response, 409, {error: 'Phòng đã ngừng hoạt động, không thể đặt mới'});
    }
    return send(response, 201, {ok: true});
  }
  const cancelMatch = url.pathname.match(/^\/api\/bookings\/(\d+)\/cancel$/);
  if (request.method === 'PATCH' && cancelMatch) {
    const id = Number(cancelMatch[1]);
    const result = db
      .prepare('UPDATE bookings SET cancelled_at = ? WHERE id = ? AND cancelled_at IS NULL')
      .run(new Date().toISOString(), id);
    if (result.changes === 0) {
      return send(response, 404, {error: 'Không tìm thấy'});
    }
    return send(response, 200, {ok: true});
  }
  const rescheduleMatch = url.pathname.match(/^\/api\/bookings\/(\d+)\/reschedule$/);
  if (request.method === 'PATCH' && rescheduleMatch) {
    const id = Number(rescheduleMatch[1]);
    let body;
    try {
      body = await readJson(request);
    } catch {
      return send(response, 400, {error: 'Thông tin chưa hợp lệ'});
    }
    const {startTime, endTime} = body || {};
    if (!startTime || !endTime || endTime <= startTime) {
      return send(response, 400, {error: 'Thông tin chưa hợp lệ'});
    }
    const existing = db
      .prepare(`
        SELECT b.id, b.room_id, b.owner, b.title, b.date, r.is_active AS isActive
        FROM bookings b JOIN rooms r ON r.id = b.room_id
        WHERE b.id = ? AND b.cancelled_at IS NULL
      `)
      .get(id);
    if (!existing) {
      return send(response, 404, {error: 'Không tìm thấy'});
    }
    if (!existing.isActive) {
      return send(response, 409, {error: 'Phòng đã ngừng hoạt động, không thể đổi giờ lịch'});
    }
    const clash = db
      .prepare('SELECT id FROM bookings WHERE room_id = ? AND date = ? AND cancelled_at IS NULL AND id != ? AND start_time < ? AND end_time > ?')
      .get(existing.room_id, existing.date, id, endTime, startTime);
    if (clash) {
      return send(response, 409, {error: 'Phòng đã có người đặt trong giờ này'});
    }
    let newId;
    db.exec('BEGIN');
    try {
      const updated = db
        .prepare('UPDATE bookings SET cancelled_at = ? WHERE id = ? AND cancelled_at IS NULL')
        .run(new Date().toISOString(), id);
      if (updated.changes === 0) {
        db.exec('ROLLBACK');
        return send(response, 404, {error: 'Không tìm thấy'});
      }
      const inserted = db
        .prepare('INSERT INTO bookings (room_id, owner, title, date, start_time, end_time) VALUES (?, ?, ?, ?, ?, ?)')
        .run(existing.room_id, existing.owner, existing.title, existing.date, startTime, endTime);
      newId = Number(inserted.lastInsertRowid);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    const booking = db.prepare(`${BOOKING_SELECT} WHERE b.id = ?`).get(newId);
    return send(response, 200, {ok: true, booking});
  }
  return send(response, 404, {error: 'Không tìm thấy'});
});

server.listen(Number(process.env.PORT || 5191), () => {
  const address = server.address();
  console.log(`API: http://localhost:${address.port}`);
});
