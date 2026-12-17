import { useEffect, useState, useMemo, useCallback } from 'react'
import './App.css'

import logoAppa from './assets/Appa-cmc-nen-toi - Copy.png'
import logoAppaF from './assets/Appa-cmc-chu-trang-(trong-suot).png'
import heroBg from './assets/Frame-1629.png'
import ptBg from './assets/PT.png'
import zaloIcon from './assets/icons8-zalo-50.png'
import qrZalo from './assets/qr-zalo.jpg'

const GOOGLE_SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbzD7AVwQoWvYkUyzHGVM9XFqvwAm8cX5C_kkn_MExe7u_S0EE-H7xsYJvw6JLrBB5ks/exec'

// API của CMS để lưu đăng ký lịch làm việc vào cơ sở dữ liệu
const CMS_API_URL = import.meta.env.VITE_CMS_API_URL || 'http://localhost:4000/api'

const BOOKINGS_ENABLED = true
const MAX_SLOTS_PER_TIME = 3
const HOLIDAYS = [
  '01/01',
  '30/04',
  '01/05',
  '02/09',
  '03/09',
]

const MONTHS = [
  'Tháng 1', 'Tháng 2', 'Tháng 3', 'Tháng 4', 'Tháng 5', 'Tháng 6',
  'Tháng 7', 'Tháng 8', 'Tháng 9', 'Tháng 10', 'Tháng 11', 'Tháng 12'
]

const WEEKDAYS = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7']

const INITIAL_TIME_SLOTS = [
  { id: 1, time: '09:00 - 10:00' },
  { id: 2, time: '10:00 - 11:00' },
  { id: 3, time: '11:00 - 12:00' },
  { id: 4, time: '13:00 - 14:00' },
  { id: 5, time: '14:00 - 15:00' },
  { id: 6, time: '15:00 - 16:00' },
  { id: 7, time: '16:00 - 17:00' },
]

const MINIMUM_NOTICE_IN_HOURS = 3

// Chuẩn hóa mọi chuỗi ngày (VD: "Thứ Năm, 24/12/2026" hoặc ISO date) về dạng "DD/MM/YYYY" để tránh lệch key với Google Sheet
function normalizeDateKey(rawDate) {
  if (!rawDate) return ''
  const str = String(rawDate).trim()
  const ddmmyyyyMatch = str.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/)
  if (ddmmyyyyMatch) {
    const day = ddmmyyyyMatch[1].padStart(2, '0')
    const month = ddmmyyyyMatch[2].padStart(2, '0')
    const year = ddmmyyyyMatch[3]
    return `${day}/${month}/${year}`
  }
  const parsed = new Date(str)
  if (!Number.isNaN(parsed.getTime())) {
    const day = String(parsed.getDate()).padStart(2, '0')
    const month = String(parsed.getMonth() + 1).padStart(2, '0')
    const year = parsed.getFullYear()
    return `${day}/${month}/${year}`
  }
  return str
}

// Chuẩn hóa khung giờ (VD: "09:00-10:00" hoặc "09:00 - 10:00" -> "09:00 - 10:00")
function normalizeSlotKey(rawSlot) {
  if (!rawSlot) return ''
  return String(rawSlot)
    .trim()
    .replace(/\s*-\s*/g, ' - ')
    .replace(/\s+/g, ' ')
}

function getSlotStartTime(slot, selectedDate) {
  const [hour, minute] = slot.time.split(' - ')[0].split(':').map(Number)
  return new Date(selectedDate.year, selectedDate.month, selectedDate.day, hour, minute)
}

// Khung giờ bị khoá (xám, không bấm được) nếu thời điểm bắt đầu cách hiện tại chưa đủ 3 tiếng
function isSlotTooSoon(slot, selectedDate, currentTime) {
  if (!selectedDate) return true
  const slotStart = getSlotStartTime(slot, selectedDate)
  const earliestBookableTime = new Date(currentTime.getTime() + MINIMUM_NOTICE_IN_HOURS * 60 * 60 * 1000)
  return slotStart < earliestBookableTime
}

function getFirstAvailableSlotId(selectedDate, currentTime) {
  const slot = INITIAL_TIME_SLOTS.find((s) => !isSlotTooSoon(s, selectedDate, currentTime))
  return slot ? slot.id : null
}

function App() {
  const [currentTime, setCurrentTime] = useState(() => new Date())
  const [currentMonth, setCurrentMonth] = useState(() => currentTime.getMonth())
  const [currentYear, setCurrentYear] = useState(() => currentTime.getFullYear())
  const [selectedDate, setSelectedDate] = useState(() => ({
    year: currentTime.getFullYear(),
    month: currentTime.getMonth(),
    day: currentTime.getDate()
  }))
  const [selectedSlot, setSelectedSlot] = useState(() => {
    const today = {
      year: currentTime.getFullYear(),
      month: currentTime.getMonth(),
      day: currentTime.getDate()
    }
    return getFirstAvailableSlotId(today, currentTime)
  })

  const [artistName, setArtistName] = useState('')
  const [stageName, setStageName] = useState('')
  const [snsAccount, setSnsAccount] = useState('')
  const [musicChannel, setMusicChannel] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [confirmedPhone, setConfirmedPhone] = useState('')
  const [errors, setErrors] = useState({})
  const [loading, setLoading] = useState(false)
  const [showModal, setShowModal] = useState(false)

  // Cấu trúc đã chuẩn hóa: { ["DD/MM/YYYY"]: { ["HH:mm - HH:mm"]: count } }
  const [bookings, setBookings] = useState({})

  const fetchBookedSlots = useCallback(async () => {
    try {
      const res = await fetch(`${GOOGLE_SCRIPT_URL}?action=getBookings&_t=${Date.now()}`, {
        method: 'GET',
        cache: 'no-store'
      })
      const json = await res.json()
      const rawMap = json?.bookedMap || json?.data || (json && typeof json === 'object' && !json.status ? json : null)

      if (rawMap && typeof rawMap === 'object') {
        const normalizedMap = {}
        Object.entries(rawMap).forEach(([rawDate, slotsObj]) => {
          const dateKey = normalizeDateKey(rawDate)
          if (!dateKey || !slotsObj || typeof slotsObj !== 'object') return

          if (!normalizedMap[dateKey]) {
            normalizedMap[dateKey] = {}
          }

          Object.entries(slotsObj).forEach(([rawSlot, count]) => {
            const slotKey = normalizeSlotKey(rawSlot)
            const numericCount = Number(count) || 0
            normalizedMap[dateKey][slotKey] = (normalizedMap[dateKey][slotKey] || 0) + numericCount
          })
        })
        setBookings(normalizedMap)
      }
    } catch (err) {
      console.error('Không thể tải dữ liệu slot đã đặt:', err)
    }
  }, [])

  useEffect(() => {
    fetchBookedSlots()
    const timer = window.setInterval(() => setCurrentTime(new Date()), 60_000)
    return () => window.clearInterval(timer)
  }, [fetchBookedSlots])

  const checkIsDisabledDate = (year, month, day) => {
    const dateObj = new Date(year, month, day)
    const dayOfWeek = dateObj.getDay()

    if (dayOfWeek === 0 || dayOfWeek === 6) {
      return true
    }

    const dayFormatted = String(day).padStart(2, '0')
    const monthFormatted = String(month + 1).padStart(2, '0')
    const dateStr = `${dayFormatted}/${monthFormatted}`
    if (HOLIDAYS.includes(dateStr)) {
      return true
    }

    return false
  }

  const calendarDays = useMemo(() => {
    const firstDay = new Date(currentYear, currentMonth, 1).getDay()
    const daysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate()
    const days = []

    const prevMonthDays = new Date(currentYear, currentMonth, 0).getDate()
    const prevMonth = currentMonth === 0 ? 11 : currentMonth - 1
    const prevYear = currentMonth === 0 ? currentYear - 1 : currentYear

    for (let i = firstDay - 1; i >= 0; i--) {
      const day = prevMonthDays - i
      const isDisabled = checkIsDisabledDate(prevYear, prevMonth, day)
      days.push({
        day,
        month: prevMonth,
        year: prevYear,
        isCurrentMonth: false,
        isDisabled
      })
    }

    for (let d = 1; d <= daysInMonth; d++) {
      const isDisabled = checkIsDisabledDate(currentYear, currentMonth, d)
      days.push({
        day: d,
        month: currentMonth,
        year: currentYear,
        isCurrentMonth: true,
        isDisabled
      })
    }

    const remaining = 35 - days.length
    const nextMonth = currentMonth === 11 ? 0 : currentMonth + 1
    const nextYear = currentMonth === 11 ? currentYear + 1 : currentYear

    for (let d = 1; d <= (remaining > 0 ? remaining : remaining + 7); d++) {
      const isDisabled = checkIsDisabledDate(nextYear, nextMonth, d)
      days.push({
        day: d,
        month: nextMonth,
        year: nextYear,
        isCurrentMonth: false,
        isDisabled
      })
    }
    return days
  }, [currentMonth, currentYear])

  const isSelectedDateDisabled = useMemo(() => {
    if (!selectedDate) return true
    return checkIsDisabledDate(selectedDate.year, selectedDate.month, selectedDate.day)
  }, [selectedDate])

  const timeSlotsWithStatus = useMemo(
    () => INITIAL_TIME_SLOTS.map((slot) => ({
      ...slot,
      isTooSoon: isSlotTooSoon(slot, selectedDate, currentTime)
    })),
    [selectedDate, currentTime]
  )

  const activeSlotObj = timeSlotsWithStatus.find((slot) => slot.id === selectedSlot)

  // Key chuẩn hóa "DD/MM/YYYY" để tra cứu số lượt đặt
  const selectedDateKey = useMemo(() => {
    if (!selectedDate) return ''
    const dayFormatted = String(selectedDate.day).padStart(2, '0')
    const monthFormatted = String(selectedDate.month + 1).padStart(2, '0')
    return `${dayFormatted}/${monthFormatted}/${selectedDate.year}`
  }, [selectedDate])

  // Chuỗi hiển thị đầy đủ gửi lên Sheet & UI
  const selectedDateStr = useMemo(() => {
    if (!selectedDate) return '--'
    const dayOfWeekNames = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy']
    const dateObj = new Date(selectedDate.year, selectedDate.month, selectedDate.day)
    const dayName = dayOfWeekNames[dateObj.getDay()]
    return `${dayName}, ${selectedDateKey}`
  }, [selectedDate, selectedDateKey])

  const getSlotBookedCount = useCallback((slotTime) => {
    if (!selectedDateKey || !bookings[selectedDateKey]) return 0
    const normalizedSlot = normalizeSlotKey(slotTime)
    return bookings[selectedDateKey][normalizedSlot] || 0
  }, [selectedDateKey, bookings])

  const isActiveSlotBookable = !!activeSlotObj &&
    !activeSlotObj.isTooSoon &&
    getSlotBookedCount(activeSlotObj.time) < MAX_SLOTS_PER_TIME

  const handleDateSelect = (item) => {
    if (!BOOKINGS_ENABLED || item.isDisabled) return

    if (item.month !== currentMonth) {
      setCurrentMonth(item.month)
      setCurrentYear(item.year)
    }

    const nextDate = {
      year: item.year,
      month: item.month,
      day: item.day
    }
    setSelectedDate(nextDate)
    setSelectedSlot(getFirstAvailableSlotId(nextDate, currentTime))
  }

  const handleSlotClick = (slot) => {
    if (!BOOKINGS_ENABLED || isSelectedDateDisabled || slot.isTooSoon) return
    const bookedCount = getSlotBookedCount(slot.time)
    if (bookedCount >= MAX_SLOTS_PER_TIME) return
    setSelectedSlot(slot.id)
  }

  const validate = () => {
    const newErrors = {}
    if (!selectedDate || isSelectedDateDisabled) newErrors.date = 'Vui lòng chọn ngày làm việc hợp lệ'
    if (!isActiveSlotBookable) newErrors.slot = 'Vui lòng chọn khung giờ còn hiệu lực'
    if (!artistName.trim()) newErrors.artistName = 'Vui lòng nhập họ và tên nghệ sĩ'
    if (!stageName.trim()) newErrors.stageName = 'Vui lòng nhập nghệ danh'
    if (!snsAccount.trim()) newErrors.snsAccount = 'Vui lòng nhập tài khoản SNS'
    if (!musicChannel.trim()) newErrors.musicChannel = 'Vui lòng nhập kênh phát hành sản phẩm âm nhạc'
    if (!phone.trim()) {
      newErrors.phone = 'Vui lòng nhập số điện thoại'
    } else if (!/^(0[3|5|7|8|9])+([0-9]{8})$/.test(phone.trim())) {
      newErrors.phone = 'Số điện thoại không hợp lệ (10 chữ số)'
    }
    if (!email.trim()) {
      newErrors.email = 'Vui lòng nhập email'
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      newErrors.email = 'Email không hợp lệ'
    }
    setErrors(newErrors)
    return Object.keys(newErrors).length === 0
  }

  const resetFormFields = () => {
    setArtistName('')
    setStageName('')
    setSnsAccount('')
    setMusicChannel('')
    setPhone('')
    setEmail('')
    setErrors({})
  }

  const handleSubmit = async () => {
    if (!BOOKINGS_ENABLED) return
    if (!validate()) return

    if (isSelectedDateDisabled) {
      alert('Trung tâm không làm việc vào Thứ 7, Chủ Nhật hoặc Ngày lễ. Vui lòng chọn ngày khác!')
      return
    }

    const slotTimeValue = activeSlotObj ? activeSlotObj.time : ''
    if (!isActiveSlotBookable) {
      alert('Khung giờ này vừa mới hết chỗ hoặc chưa đủ thời gian 3 tiếng để đặt, vui lòng chọn khung giờ khác!')
      return
    }

    setLoading(true)

    const trimmedPhone = phone.trim()
    const payload = {
      bookingDate: selectedDateStr,
      timeSlot: slotTimeValue,
      artistName: artistName.trim(),
      stageName: stageName.trim(),
      snsAccount: snsAccount.trim(),
      musicChannel: musicChannel.trim(),
      phone: trimmedPhone,
      email: email.trim(),
      maxSlots: MAX_SLOTS_PER_TIME
    }

    try {
      const response = await fetch(GOOGLE_SCRIPT_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'text/plain;charset=utf-8',
        },
        body: JSON.stringify(payload)
      })

      const result = await response.json()

      if (result.status === 'full') {
        setLoading(false)
        alert(result.message || 'Khung giờ này đã đủ số lượng đăng ký.')
        fetchBookedSlots()
        return
      }

      if (result.status !== 'success' && result.status !== 'ok') {
        throw new Error(result.message || 'Không thể lưu đăng ký.')
      }

      // Cập nhật ngay số slot đã đặt trên giao diện theo key chuẩn hóa DD/MM/YYYY
      const normalizedSlot = normalizeSlotKey(slotTimeValue)
      setBookings((prev) => {
        const dateBookings = prev[selectedDateKey] || {}
        const currentSlotCount = dateBookings[normalizedSlot] || 0
        return {
          ...prev,
          [selectedDateKey]: {
            ...dateBookings,
            [normalizedSlot]: currentSlotCount + 1
          }
        }
      })

      // Đồng bộ lại từ server để đảm bảo chính xác tuyệt đối
      fetchBookedSlots()

      // Gửi dữ liệu lên CMS backend để lưu vào cơ sở dữ liệu
      try {
        await fetch(`${CMS_API_URL}/work-schedule-registrations`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            bookingDate: selectedDateStr,
            timeSlot: slotTimeValue,
            artistName: artistName.trim(),
            stageName: stageName.trim(),
            snsAccount: snsAccount.trim(),
            musicChannel: musicChannel.trim(),
            phone: trimmedPhone,
            email: email.trim(),
          }),
        })
      } catch (cmsErr) {
        // Không chặn luồng chính nếu CMS gặp lỗi; chỉ log và thông báo nhẹ
        console.error('Không thể gửi dữ liệu đăng ký lên CMS:', cmsErr)
      }

      setConfirmedPhone(trimmedPhone)
      setLoading(false)
      setShowModal(true)
      resetFormFields()
    } catch (error) {
      console.error('Lỗi khi gửi dữ liệu:', error)
      setLoading(false)
      alert('Đã xảy ra lỗi khi gửi đăng ký: ' + error.message)
    }
  }

  return (
    <div className="page">
      {/* ===== HEADER ===== */}
      <header className="header">
        <div className="header-brand">
          <img src={logoAppa} alt="APPA CMC Logo" className="header-logo-img" />
          <div className="header-text-block">
            <span className="header-title-vn">
              TRUNG TÂM KHAI THÁC QUYỀN BIỂU DIỄN ÂM NHẠC VIỆT NAM (APPA - CMC)
            </span>
            <span className="header-title-en">
              Vietnam association for rights performance of music performing artists - Collective management center
            </span>
          </div>
        </div>

        <div className="header-action-wrapper">
          <a
            href="https://www.appa.org.vn/"
            target="_blank"
            rel="noopener noreferrer"
            className="header-back"
          >
            VỀ TRANG CHỦ
          </a>
        </div>
      </header>

      {/* ===== HERO BANNER ===== */}
      <section
        className="hero"
        style={{ backgroundImage: `url(${heroBg})` }}
      >
        <div className="hero-content">
          <h1>ĐĂNG KÝ LỊCH LÀM VIỆC</h1>
          <p className="hero-desc">
            Chủ động đặt lịch để được hỗ trợ nhanh chóng khi đến làm việc
            <br />
            Nghệ sĩ có thể tra cứu trước dữ liệu các ca khúc của mình trên hệ thống của trung tâm
          </p>
        </div>

        <div className="hero-cta-wrapper">
          <a
            href="https://works.search.appa.org.vn/"
            target="_blank"
            rel="noopener noreferrer"
            className="hero-cta"
          >
            TRA CỨU BÀI HÁT
          </a>
        </div>
      </section>

      {/* ===== MAIN BODY LAYOUT ===== */}
      <main className="main-layout">
        <div className="left-column">

          {/* SECTION 1: CHỌN LỊCH HẸN */}
          <div className="booking-card">
            <div className="card-section-title">
              <span className="icon-calendar-title">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#0f52ba" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
                  <line x1="16" y1="2" x2="16" y2="6"></line>
                  <line x1="8" y1="2" x2="8" y2="6"></line>
                  <line x1="3" y1="10" x2="21" y2="10"></line>
                </svg>
              </span>
              <h2>1. Chọn lịch hẹn</h2>
            </div>

            <div className="booking-picker-grid">
              <div className="calendar-box">
                <div className="cal-sub-label">Ngày đến làm việc</div>

                <div className="mini-calendar">
                  <div className="mini-cal-header">
                    <div className="select-group">
                      <select
                        value={currentMonth}
                        disabled={!BOOKINGS_ENABLED}
                        onChange={(e) => setCurrentMonth(Number(e.target.value))}
                      >
                        {MONTHS.map((m, idx) => (
                          <option key={idx} value={idx}>{m}</option>
                        ))}
                      </select>
                      <select
                        value={currentYear}
                        disabled={!BOOKINGS_ENABLED}
                        onChange={(e) => setCurrentYear(Number(e.target.value))}
                      >
                        <option value={2025}>2025</option>
                        <option value={2026}>2026</option>
                        <option value={2027}>2027</option>
                      </select>
                    </div>
                  </div>

                  <div className="mini-cal-weekdays">
                    {WEEKDAYS.map((wd) => (
                      <div key={wd} className="weekday-cell">{wd}</div>
                    ))}
                  </div>

                  <div className="mini-cal-days">
                    {calendarDays.map((item, index) => {
                      const isSelected = selectedDate &&
                        item.day === selectedDate.day &&
                        item.month === selectedDate.month &&
                        item.year === selectedDate.year

                      let dayClass = 'day-cell'
                      if (!item.isCurrentMonth) dayClass += ' other-month'
                      if (item.isDisabled) dayClass += ' is-disabled'
                      if (!BOOKINGS_ENABLED) dayClass += ' is-booking-closed'
                      if (isSelected && !item.isDisabled && BOOKINGS_ENABLED) dayClass += ' selected'

                      return (
                        <button
                          key={index}
                          className={dayClass}
                          disabled={!BOOKINGS_ENABLED || item.isDisabled}
                          onClick={() => handleDateSelect(item)}
                          title={!BOOKINGS_ENABLED
                            ? 'Trung tâm đang tạm ngừng nhận đăng ký'
                            : item.isDisabled
                              ? 'Trung tâm không làm việc vào Thứ 7, CN hoặc Ngày lễ'
                              : ''}
                        >
                          {item.day}
                        </button>
                      )
                    })}
                  </div>
                </div>
              </div>

              <div className="slots-box">
                <div className="cal-sub-label">Khung giờ làm việc (Tối đa 3 slot/khung giờ)</div>

                {isSelectedDateDisabled ? (
                  <div className="disabled-day-notice">
                    Trung tâm không làm việc vào Thứ 7, Chủ Nhật và các ngày Lễ. Vui lòng chọn ngày khác trên lịch.
                  </div>
                ) : (
                  <div className="slots-grid-2col">
                    {timeSlotsWithStatus.map((slot) => {
                      const bookedCount = getSlotBookedCount(slot.time)
                      const remainingSlots = Math.max(0, MAX_SLOTS_PER_TIME - bookedCount)
                      const isFull = remainingSlots === 0
                      const isLocked = isFull || slot.isTooSoon
                      const isSelected = selectedSlot === slot.id && !isLocked

                      let slotClass = 'slot-item'
                      if (isLocked) slotClass += ' is-booked'
                      else if (isSelected) slotClass += ' is-selected'
                      if (!BOOKINGS_ENABLED) slotClass += ' is-booking-closed'

                      return (
                        <button
                          key={slot.id}
                          className={slotClass}
                          disabled={!BOOKINGS_ENABLED || isLocked}
                          onClick={() => handleSlotClick(slot)}
                        >
                          <div>{slot.time}</div>
                          <span style={{ fontSize: '11px', opacity: 0.85, fontWeight: 'normal' }}>
                            {isFull
                              ? '(Đã kín)'
                              : slot.isTooSoon
                                ? '(Cần đặt trước 3 tiếng)'
                                : `(Còn ${remainingSlots}/${MAX_SLOTS_PER_TIME} slot)`}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                )}

                <div className="slots-legend">
                  <div className="legend-item">
                    <span className="legend-box available"></span>
                    <span>Còn trống</span>
                  </div>
                  <div className="legend-item">
                    <span className="legend-box selected"></span>
                    <span>Đã chọn</span>
                  </div>
                  <div className="legend-item">
                    <span className="legend-box booked"></span>
                    <span>Đã kín (Đủ 3 slot)</span>
                  </div>
                  <div className="legend-item">
                    <span className="legend-box disabled-legend-box"></span>
                    <span>Nghỉ T7/CN/Lễ</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* SECTION 2: THÔNG TIN NGHỆ SĨ */}
          <div className="booking-card">
            <div className="card-section-title">
              <span className="icon-user-title">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#0f52ba" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
                  <circle cx="12" cy="7" r="4"></circle>
                </svg>
              </span>
              <h2>2. Anh/chị tới đăng ký cho nghệ sĩ nào?</h2>
            </div>

            <div className="form-grid-2col">
              <div className="form-field">
                <label><span className="star">*</span> Họ và tên nghệ sĩ</label>
                <input
                  type="text"
                  placeholder="Nhập họ và tên nghệ sĩ"
                  value={artistName}
                  onChange={(e) => setArtistName(e.target.value)}
                  className={errors.artistName ? 'input-error' : ''}
                />
                {errors.artistName && <span className="error-text">{errors.artistName}</span>}
              </div>

              <div className="form-field">
                <label><span className="star">*</span> Nghệ danh</label>
                <input
                  type="text"
                  placeholder="Nhập nghệ danh nghệ sĩ"
                  value={stageName}
                  onChange={(e) => setStageName(e.target.value)}
                  className={errors.stageName ? 'input-error' : ''}
                />
                {errors.stageName && <span className="error-text">{errors.stageName}</span>}
              </div>

              <div className="form-field">
                <label><span className="star">*</span> Tài khoản SNS (Facebook, Instagram,...)</label>
                <input
                  type="text"
                  placeholder="Nhập link tài khoản SNS của nghệ sĩ"
                  value={snsAccount}
                  onChange={(e) => setSnsAccount(e.target.value)}
                  className={errors.snsAccount ? 'input-error' : ''}
                />
                {errors.snsAccount && <span className="error-text">{errors.snsAccount}</span>}
              </div>

              <div className="form-field">
                <label><span className="star">*</span> Kênh phát hành sản phẩm âm nhạc (YT, Zing, ...)</label>
                <input
                  type="text"
                  placeholder="Nhập link kênh phát hành sản phẩm âm nhạc"
                  value={musicChannel}
                  onChange={(e) => setMusicChannel(e.target.value)}
                  className={errors.musicChannel ? 'input-error' : ''}
                />
                {errors.musicChannel && <span className="error-text">{errors.musicChannel}</span>}
              </div>
            </div>
          </div>

          {/* SECTION 3: THÔNG TIN NGƯỜI TỚI LÀM VIỆC */}
          <div className="booking-card">
            <div className="card-section-title">
              <span className="icon-user-title">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#0f52ba" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
                  <circle cx="12" cy="7" r="4"></circle>
                </svg>
              </span>
              <h2>3. Thông tin người tới làm việc</h2>
            </div>

            <div className="form-grid-2col">
              <div className="form-field">
                <label><span className="star">*</span> Số điện thoại (Nhận thông báo Zalo)</label>
                <input
                  type="text"
                  placeholder="Nhập số điện thoại"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className={errors.phone ? 'input-error' : ''}
                />
                {errors.phone && <span className="error-text">{errors.phone}</span>}
              </div>

              <div className="form-field">
                <label><span className="star">*</span> Email</label>
                <input
                  type="email"
                  placeholder="Nhập email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className={errors.email ? 'input-error' : ''}
                />
                {errors.email && <span className="error-text">{errors.email}</span>}
              </div>
            </div>
          </div>

        </div>

        {/* ===== RIGHT SIDEBAR ===== */}
        <div className="right-column">
          <div className="sidebar-card">
            <div className="sidebar-card-title">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#0f52ba" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
                <line x1="16" y1="2" x2="16" y2="6"></line>
                <line x1="8" y1="2" x2="8" y2="6"></line>
                <line x1="3" y1="10" x2="21" y2="10"></line>
              </svg>
              <span>Thông tin lịch hẹn</span>
            </div>

            <div className="summary-section">
              <div className="summary-label">Ngày đến làm việc</div>
              <div className="summary-value-highlight">
                {isSelectedDateDisabled ? 'Không làm việc (Ngày nghỉ/Lễ)' : selectedDateStr}
              </div>

              <div className="summary-label" style={{ marginTop: 16 }}>Khung giờ</div>
              <div className="summary-value-highlight">
                {!isSelectedDateDisabled && isActiveSlotBookable
                  ? activeSlotObj.time
                  : 'Chưa chọn'}
              </div>
            </div>

            <div className="summary-divider" />

            <div className="summary-notes">
              <div className="notes-title">Lưu ý</div>
              <div className="note-item">
                <span className="check-icon">✓</span>
                <span>Vui lòng đến đúng giờ đã đăng ký</span>
              </div>
              <div className="note-item">
                <span className="check-icon">✓</span>
                <span>Mỗi khung giờ chỉ nhận tối đa 3 lượt đăng ký</span>
              </div>
              <div className="note-item">
                <span className="check-icon">✓</span>
                <span>Nếu có thay đổi lịch hẹn, hãy liên hệ qua zalo (bấm vào liên kết Zalo APPA CMC)</span>
              </div>
            </div>
          </div>

          <div className="contact-card" style={{ backgroundImage: `url(${ptBg})` }}>
            <div className="contact-title">Liên hệ</div>
            <div className="contact-list">
              <div className="contact-row">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#0f52ba" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"></path>
                </svg>
                <span className="contact-text font-bold">0989 115 323</span>
              </div>

              <div className="contact-row">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#0f52ba" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"></path>
                  <polyline points="22,6 12,13 2,6"></polyline>
                </svg>
                <span className="contact-text font-bold">cmc@appa.org.vn</span>
              </div>

              <div className="contact-row-zalo">
                <div className="contact-row">
                  <img
                    src={zaloIcon}
                    alt="Zalo Icon"
                    style={{ width: 20, height: 20, objectFit: 'contain' }}
                  />
                  <a
                    href="https://zalo.me/1529737094895409932"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="contact-text font-bold"
                    style={{ color: '#0f52ba', textDecoration: 'none' }}
                  >
                    Zalo APPA CMC
                  </a>
                </div>
                <img
                  src={qrZalo}
                  alt="QR Zalo APPA CMC"
                  className="zalo-qr-image"
                />
              </div>

              <div className="contact-row">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#0f52ba" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="10"></circle>
                  <polyline points="12 6 12 12 16 14"></polyline>
                </svg>
                <span className="contact-text font-bold">8:00 - 17:00 (T2 - T6)</span>
              </div>
            </div>
          </div>

          <button
            className="btn-submit-booking"
            onClick={handleSubmit}
            disabled={!BOOKINGS_ENABLED || loading || isSelectedDateDisabled}
          >
            {loading ? 'ĐANG XỬ LÝ...' : BOOKINGS_ENABLED ? 'ĐĂNG KÝ LỊCH HẸN' : 'TẠM NGỪNG NHẬN ĐĂNG KÝ'}
          </button>

        </div>
      </main>

      {/* ===== FOOTER ===== */}
      <footer className="footer">
        <div className="footer-container">
          <div className="footer-top">
            <div className="footer-brand-center">
              <div className="footer-logo-title-row">
                <img src={logoAppaF} alt="APPA CMC Logo" className="footer-logo" />
                <div className="footer-titles">
                  <h2 className="footer-title-main">
                    TRUNG TÂM KHAI THÁC QUYỀN BIỂU DIỄN ÂM NHẠC VIỆT NAM (APPA - CMC)
                  </h2>
                  <p className="footer-title-sub">
                    Vietnam association for rights performance of music performing artists - Collective management center
                  </p>
                </div>
              </div>

              <div className="footer-policy-links">
                <a href="#">Điều khoản sử dụng</a>
                <span className="footer-policy-divider">|</span>
                <a href="#">Chính sách bảo mật dữ liệu cá nhân</a>
              </div>
            </div>
          </div>

          <div className="footer-main-grid">
            <div className="footer-col-info">
              <div className="footer-socials">
                <a href="#" className="social-icon" aria-label="Facebook">
                  <svg width="18" height="18" fill="currentColor" viewBox="0 0 24 24">
                    <path d="M22 12c0-5.523-4.477-10-10-10S2 6.477 2 12c0 4.991 3.657 9.128 8.438 9.878v-6.987h-2.54V12h2.54V9.797c0-2.506 1.492-3.89 3.777-3.89 1.094 0 2.238.195 2.238.195v2.46h-1.26c-1.243 0-1.63.771-1.63 1.562V12h2.773l-.443 2.891h-2.33v6.988C18.343 21.128 22 16.991 22 12z" />
                  </svg>
                </a>
                <a href="#" className="social-icon" aria-label="Instagram">
                  <svg width="18" height="18" fill="currentColor" viewBox="0 0 24 24">
                    <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838c-3.403 0-6.162 2.759-6.162 6.162s2.759 6.163 6.162 6.163 6.162-2.759 6.162-6.163c0-3.403-2.759-6.162-6.162-6.162zm0 10.162c-2.209 0-4-1.79-4-4 0-2.209 1.791-4 4-4s4 1.791 4 4c0 2.21-1.791 4-4 4zm6.406-11.845c-.796 0-1.441.645-1.441 1.44s.645 1.44 1.441 1.44c.795 0 1.439-.645 1.439-1.44s-.644-1.44-1.439-1.44z" />
                  </svg>
                </a>
                <a href="#" className="social-icon" aria-label="YouTube">
                  <svg width="18" height="18" fill="currentColor" viewBox="0 0 24 24">
                    <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
                  </svg>
                </a>
                <a href="#" className="social-icon" aria-label="LinkedIn">
                  <svg width="18" height="18" fill="currentColor" viewBox="0 0 24 24">
                    <path d="M19 0h-14c-2.761 0-5 2.239-5 5v14c0 2.761 2.239 5 5 5h14c2.762 0 5-2.239 5-5v-14c0-2.761-2.238-5-5-5zm-11 19h-3v-11h3v11zm-1.5-12.268c-.966 0-1.75-.79-1.75-1.764s.784-1.764 1.75-1.764 1.75.79 1.75 1.764-.783 1.764-1.75 1.764zm13.5 12.268h-3v-5.604c0-3.368-4-3.113-4 0v5.604h-3v-11h3v1.765c1.396-2.586 7-2.777 7 2.476v6.759z" />
                  </svg>
                </a>
              </div>

              <div className="footer-address-block">
                <p className="address-label">Địa chỉ:</p>
                <p className="address-line">Hà Nội: Tòa W1, Vinhomes Westpoint, Đỗ Đức Dục, Phường Từ Liêm, Hà Nội</p>
                <p className="address-line">TP. HCM: 22A Cộng Hoà, Phường Tân Sơn Nhất, Tp. Hồ Chí Minh</p>
                <p className="address-line"><span className="address-bold">TEL:</span> (+84) 989 115 323</p>
                <p className="address-line"><span className="address-bold">E-MAIL:</span> cmc@appa.org.vn</p>
              </div>

              <div className="footer-copyright">
                Bản quyền thuộc về © 2026 APPA - CMC.
              </div>
            </div>

            <div className="footer-col-nav">
              <h3 className="footer-col-title">Hạng mục</h3>
              <ul className="footer-menu">
                <li><a href="#">Về Trung tâm</a></li>
                <li><a href="#">Tin tức & Sự kiện</a></li>
                <li><a href="#">Hướng dẫn gia nhập</a></li>
                <li><a href="#">Dành cho hội viên</a></li>
                <li><a href="#">Thư viện</a></li>
              </ul>
            </div>

            <div className="footer-col-nav">
              <h3 className="footer-col-title">Truy cập nhanh</h3>
              <ul className="footer-menu">
                <li><a href="#">Hướng dẫn gia nhập</a></li>
                <li><a href="#">Đăng ký hội viên</a></li>
                <li><a href="#">Đăng ký thông tin biểu diễn</a></li>
                <li><a href="#">Pháp luật Việt Nam</a></li>
                <li><a href="#">Các loại biểu mẫu</a></li>
              </ul>
            </div>

            <div className="footer-col-nav">
              <h3 className="footer-col-title">Hỗ trợ</h3>
              <ul className="footer-menu">
                <li><a href="#">Câu hỏi thường gặp</a></li>
                <li><a href="#">Đăng câu hỏi</a></li>
                <li><a href="#">Liên hệ</a></li>
              </ul>
            </div>
          </div>
        </div>
      </footer>

      {/* MODAL KHI THÀNH CÔNG */}
      {showModal && (
        <div className="modal-overlay" onClick={() => setShowModal(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-icon">&#10003;</div>
            <h3>Đăng ký thành công!</h3>
            <p>Thông tin lịch hẹn chúng tôi đã ghi nhận của số điện thoại và xác nhận qua Zalo <b>{confirmedPhone || phone}</b>.</p>
            <button className="modal-close" onClick={() => setShowModal(false)}>Đóng</button>
          </div>
        </div>
      )}
    </div>
  )
}

export default App