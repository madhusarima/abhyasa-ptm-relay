<?php
function loadBooking(string $id, string $teacherId): array {
    $b = bookingViews('WHERE b.id = ?', [$id])[0] ?? null;
    if (!$b) throw new AppError(404, 'NOT_FOUND', 'Booking not found.');
    if ($b['teacherId'] !== $teacherId) throw new AppError(403, 'WRONG_DESK', 'This meeting belongs to another desk.');
    return $b;
}
function needStatus(array $b, string $status, string $what): void {
    if ($b['status'] !== $status) throw new AppError(409, 'BAD_STATE', $what . ': the meeting is ' . strtolower(str_replace('_', ' ', $b['status'])) . '.');
}
function oneBooking(string $id): array { return bookingViews('WHERE b.id = ?', [$id])[0]; }

// Attendance is recorded only here: the teacher taps Start Meeting.
function startMeeting(string $id, string $teacherId, ?int $now = null): array {
    ensureGate();   // creates tables outside the transaction (MySQL commits on CREATE)
    return tx(function () use ($id, $teacherId, $now) {
        $b = loadBooking($id, $teacherId);
        $t = row('SELECT is_paused FROM teachers WHERE id = ?' . lockSuffix(), [$teacherId]);
        row('SELECT id FROM families WHERE id = ?' . lockSuffix(), [$b['familyId']]);
        $b = loadBooking($id, $teacherId);
        needStatus($b, 'PENDING', 'Cannot start');
        if (gateRequired() && scalar('SELECT COUNT(*) FROM arrivals WHERE family_id = ?', [$b['familyId']]) === 0) {
            throw new AppError(409, 'NOT_REGISTERED', 'This family has not registered at the welcome desk yet. Please ask them to register there first.');
        }
        if ((int) $t['is_paused'] === 1) throw new AppError(409, 'DESK_PAUSED', 'Resume your desk before starting a meeting.');
        if (scalar("SELECT COUNT(*) FROM bookings WHERE teacher_id = ? AND status = 'IN_PROGRESS'", [$teacherId]) > 0) {
            throw new AppError(409, 'DESK_BUSY', 'Finish the meeting in progress first.');
        }
        $else = bookingViews("WHERE b.family_id = ? AND b.status = 'IN_PROGRESS'", [$b['familyId']])[0] ?? null;
        if ($else) throw new AppError(409, 'FAMILY_BUSY', "This family is with {$else['teacherName']} ({$else['deskLabel']}) right now.", ['teacherName' => $else['teacherName'], 'deskLabel' => $else['deskLabel']]);
        q("UPDATE bookings SET status = 'IN_PROGRESS', attendance = 'PRESENT', started_at_ms = ? WHERE id = ?", [$now ?? nowMs(), $id]);
        return oneBooking($id);
    });
}
function completeMeeting(string $id, string $teacherId, ?int $now = null): array {
    return tx(function () use ($id, $teacherId, $now) {
        needStatus(loadBooking($id, $teacherId), 'IN_PROGRESS', 'Cannot complete');
        q("UPDATE bookings SET status = 'ATTENDED', completed_at_ms = ? WHERE id = ?", [$now ?? nowMs(), $id]);
        return oneBooking($id);
    });
}
function skipMeeting(string $id, string $teacherId): array {
    return tx(function () use ($id, $teacherId) {
        needStatus(loadBooking($id, $teacherId), 'PENDING', 'Cannot skip');
        q("UPDATE bookings SET status = 'SKIPPED' WHERE id = ?", [$id]);
        return oneBooking($id);
    });
}
function requeueMeeting(string $id, string $teacherId): array {
    return tx(function () use ($id, $teacherId) {
        needStatus(loadBooking($id, $teacherId), 'SKIPPED', 'Cannot put back');
        q("UPDATE bookings SET status = 'PENDING' WHERE id = ?", [$id]);
        return oneBooking($id);
    });
}
// Undo for a mistaken Start Meeting tap.
function revertStart(string $id, string $teacherId): array {
    return tx(function () use ($id, $teacherId) {
        needStatus(loadBooking($id, $teacherId), 'IN_PROGRESS', 'Cannot undo');
        q("UPDATE bookings SET status = 'PENDING', attendance = 'ABSENT', started_at_ms = NULL WHERE id = ?", [$id]);
        return oneBooking($id);
    });
}
