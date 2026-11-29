require("dotenv").config();

const express = require("express");
const cors = require("cors");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const db = require("./db");

const app = express();
const PORT = process.env.PORT || 3000;

// Same-origin deployment does not need CORS. Enable it only if a separate
// trusted frontend domain is intentionally configured.
if (process.env.CORS_ORIGIN) {
  app.use(cors({ origin: process.env.CORS_ORIGIN.split(",").map((o) => o.trim()) }));
}
// 8 MB limit: documents are sent as base64 (5 MB file ~ 6.7 MB base64)
app.use(express.json({ limit: "8mb" }));

const pdb = db.promise();

if (!process.env.JWT_SECRET) {
  throw new Error("JWT_SECRET is missing from .env file.");
}

// --------------------------------------------------
// AUTHENTICATION MIDDLEWARE
// --------------------------------------------------

function verifyToken(req, res, next) {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({
      success: false,
      message: "Authentication token required.",
    });
  }

  const token = authHeader.split(" ")[1];

  jwt.verify(token, process.env.JWT_SECRET, (err, decoded) => {
    if (err) {
      return res.status(401).json({
        success: false,
        message: "Invalid or expired token.",
      });
    }

    req.user = decoded;
    next();
  });
}

function adminOnly(req, res, next) {
  if (req.user.role !== "admin") {
    return res.status(403).json({
      success: false,
      message: "Administrator access required.",
    });
  }

  next();
}

function roleGuard(role, label) {
  return (req, res, next) => {
    if (req.user.role !== role) {
      return res.status(403).json({
        success: false,
        message: `${label} access required.`,
      });
    }
    next();
  };
}

const patientOnly = roleGuard("patient", "Patient");
const doctorOnly = roleGuard("doctor", "Doctor");

// Normalise a person's name so "Dr. S. M. Ali Hasan" matches "S. M. Ali" + "Hasan"
function normName(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/\b(prof|professor|dr|md)\b\.?/g, "")
    .replace(/[^a-z]/g, "");
}

function todayString() {
  const d = new Date();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mm}-${dd}`;
}

async function getDoctorForUser(userId) {
  const [rows] = await pdb.query("SELECT * FROM doctors WHERE user_id = ?", [
    userId,
  ]);
  return rows[0] || null;
}

// --------------------------------------------------
// HOME
// --------------------------------------------------

app.get("/health", (_req, res) => {
  res.status(200).send("ok");
});

// --------------------------------------------------
// DOCTORS
// --------------------------------------------------

app.get("/api/doctors", (req, res) => {
  const sql = `
    SELECT
      id,
      user_id,
      name,
      speciality,
      qualification,
      chamber_time,
      profile_url,
      is_available,
      COALESCE(
        NULLIF(availability_reason, ''),
        unavailable_reason
      ) AS availability_reason
    FROM doctors
    ORDER BY id ASC
  `;

  db.query(sql, (err, results) => {
    if (err) {
      console.error("Doctors fetch error:", err);

      return res.status(500).json({
        success: false,
        message: "Unable to load doctors.",
      });
    }

    res.json({
      success: true,
      count: results.length,
      doctors: results,
    });
  });
});

// --------------------------------------------------
// REGISTER PATIENT OR DOCTOR
// --------------------------------------------------

app.post("/api/auth/register", async (req, res) => {
  const { first_name, last_name, email, phone, password, role } = req.body;

  if (!first_name || !last_name || !email || !password || !role) {
    return res.status(400).json({
      success: false,
      message: "Please fill in all required fields.",
    });
  }

  if (!["patient", "doctor"].includes(role)) {
    return res.status(400).json({
      success: false,
      message: "Invalid account type.",
    });
  }

  if (String(password).length < 8) {
    return res.status(400).json({
      success: false,
      message: "Password must be at least 8 characters.",
    });
  }

  const normalizedEmail = String(email).trim().toLowerCase();
  const first = String(first_name).trim();
  const last = String(last_name).trim();

  const [existing] = await pdb.query("SELECT id FROM users WHERE email = ?", [
    normalizedEmail,
  ]);

  if (existing.length > 0) {
    return res.status(409).json({
      success: false,
      message: "Email already registered.",
    });
  }

  const passwordHash = await bcrypt.hash(password, 12);

  const [result] = await pdb.query(
    `INSERT INTO users
     (role, first_name, last_name, email, phone, password_hash)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [role, first, last, normalizedEmail, phone || null, passwordHash],
  );

  // Every doctor account needs a row in the doctors table.
  // Link to an existing unclaimed doctor with the same name, or create one.
  if (role === "doctor") {
    const [unclaimed] = await pdb.query(
      "SELECT id, name FROM doctors WHERE user_id IS NULL",
    );
    const target = normName(`${first} ${last}`);
    const match = unclaimed.find((d) => normName(d.name) === target);

    if (match) {
      await pdb.query("UPDATE doctors SET user_id = ? WHERE id = ?", [
        result.insertId,
        match.id,
      ]);
    } else {
      await pdb.query(
        `INSERT INTO doctors (user_id, name, speciality)
         VALUES (?, ?, 'General Medicine')`,
        [result.insertId, `Dr. ${first} ${last}`],
      );
    }
  }

  res.status(201).json({
    success: true,
    message: "Account created successfully.",
    user: {
      id: result.insertId,
      role,
      first_name: first,
      last_name: last,
      email: normalizedEmail,
    },
  });
});

// --------------------------------------------------
// LOGIN
// --------------------------------------------------

app.post("/api/auth/login", (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json({
      success: false,
      message: "Email and password are required.",
    });
  }

  db.query(
    "SELECT * FROM users WHERE email = ?",
    [email.trim().toLowerCase()],
    async (err, results) => {
      if (err) {
        console.error(err);

        return res.status(500).json({
          success: false,
          message: "Database error.",
        });
      }

      if (results.length === 0) {
        return res.status(401).json({
          success: false,
          message: "Invalid email or password.",
        });
      }

      const user = results[0];

      try {
        const passwordMatch = await bcrypt.compare(
          password,
          user.password_hash,
        );

        if (!passwordMatch) {
          return res.status(401).json({
            success: false,
            message: "Invalid email or password.",
          });
        }

        const token = jwt.sign(
          {
            id: user.id,
            role: user.role,
          },
          process.env.JWT_SECRET,
          {
            expiresIn: "1d",
          },
        );

        res.json({
          success: true,
          message: "Login successful.",
          token,
          user: {
            id: user.id,
            role: user.role,
            first_name: user.first_name,
            last_name: user.last_name,
            email: user.email,
          },
        });
      } catch (error) {
        console.error(error);

        res.status(500).json({
          success: false,
          message: "Login failed.",
        });
      }
    },
  );
});

// --------------------------------------------------
// ADMIN: GET ALL PATIENTS
// --------------------------------------------------

app.get("/api/admin/patients", verifyToken, adminOnly, (req, res) => {
  const sql = `
      SELECT
        id,
        first_name,
        last_name,
        email,
        phone,
        created_at
      FROM users
      WHERE role = 'patient'
      ORDER BY id DESC
    `;

  db.query(sql, (err, results) => {
    if (err) {
      console.error(err);

      return res.status(500).json({
        success: false,
        message: "Unable to load patients.",
      });
    }

    res.json({
      success: true,
      count: results.length,
      patients: results,
    });
  });
});

// --------------------------------------------------
// ADMIN: UPDATE DOCTOR AVAILABILITY
// --------------------------------------------------

app.put(
  "/api/admin/doctors/:id/availability",
  verifyToken,
  adminOnly,
  (req, res) => {
    const doctorId = Number(req.params.id);
    const { is_available } = req.body;
    const availability_reason =
      req.body.availability_reason ?? req.body.reason;

    if (!Number.isInteger(doctorId) || doctorId < 1) {
      return res.status(400).json({
        success: false,
        message: "Invalid doctor ID.",
      });
    }

    if (typeof is_available !== "boolean") {
      return res.status(400).json({
        success: false,
        message: "Availability must be true or false.",
      });
    }

    const reason = is_available ? "" : String(availability_reason || "").trim();

    db.query(
      `UPDATE doctors
       SET is_available = ?,
           availability_reason = ?,
           unavailable_reason = ?
       WHERE id = ?`,
      [is_available ? 1 : 0, reason, reason, doctorId],
      (err, result) => {
        if (err) {
          console.error(err);

          return res.status(500).json({
            success: false,
            message: "Unable to update doctor availability.",
          });
        }

        if (result.affectedRows === 0) {
          return res.status(404).json({
            success: false,
            message: "Doctor not found.",
          });
        }

        res.json({
          success: true,
          message: "Doctor availability updated successfully.",
        });
      },
    );
  },
);

// --------------------------------------------------
// ADMIN: DELETE DOCTOR
// Keeps historical prescriptions, but prevents deleting a doctor
// who has appointments so appointment history remains intact.
// --------------------------------------------------

app.delete("/api/admin/doctors/:id", verifyToken, adminOnly, async (req, res) => {
  const doctorId = Number(req.params.id);
  if (!Number.isInteger(doctorId) || doctorId < 1) {
    return res.status(400).json({ success: false, message: "Invalid doctor ID." });
  }

  let connection;
  try {
    connection = await pdb.getConnection();
    await connection.beginTransaction();

    const [doctorRows] = await connection.query(
      "SELECT id, user_id, name FROM doctors WHERE id = ? FOR UPDATE",
      [doctorId],
    );
    if (!doctorRows.length) {
      await connection.rollback();
      return res.status(404).json({ success: false, message: "Doctor not found." });
    }

    const doctor = doctorRows[0];
    const [appointmentRows] = await connection.query(
      "SELECT COUNT(*) AS total FROM appointments WHERE doctor_id = ?",
      [doctorId],
    );
    if (Number(appointmentRows[0].total) > 0) {
      await connection.rollback();
      return res.status(409).json({
        success: false,
        message: "This doctor has appointment history and cannot be deleted. Mark the doctor unavailable instead.",
      });
    }

    // Preserve old prescription details and doctor name, but detach the deleted profile.
    await connection.query(
      "UPDATE prescriptions SET doctor_id = NULL WHERE doctor_id = ?",
      [doctorId],
    );
    await connection.query("DELETE FROM doctors WHERE id = ?", [doctorId]);

    // Remove the linked login account only when this doctor has one.
    if (doctor.user_id) {
      await connection.query(
        "DELETE FROM users WHERE id = ? AND role = 'doctor'",
        [doctor.user_id],
      );
    }

    await connection.commit();
    return res.json({
      success: true,
      message: `Dr. ${doctor.name} was deleted successfully.`,
    });
  } catch (error) {
    if (connection) await connection.rollback().catch(() => {});
    console.error("Doctor deletion error:", error);
    return res.status(500).json({
      success: false,
      message: "Unable to delete doctor. Please try again.",
    });
  } finally {
    if (connection) connection.release();
  }
});

// --------------------------------------------------
// ADMIN: GET APPOINTMENTS
// --------------------------------------------------

app.get("/api/admin/appointments", verifyToken, adminOnly, (req, res) => {
  const sql = `
      SELECT
        a.id,
        a.patient_id,
        a.doctor_id,
        DATE_FORMAT(a.appointment_date, '%Y-%m-%d')
          AS appointment_date,
        a.appointment_time,
        a.status,
        a.created_at,

        CONCAT(
          COALESCE(p.first_name, ''),
          ' ',
          COALESCE(p.last_name, '')
        ) AS patient_name,

        p.email AS patient_email,
        p.phone AS patient_phone,

        d.name AS doctor_name,
        d.speciality AS doctor_speciality,
        d.is_available AS doctor_is_available,

        COALESCE(
          NULLIF(d.availability_reason, ''),
          d.unavailable_reason
        ) AS availability_reason

      FROM appointments a

      LEFT JOIN users p
        ON a.patient_id = p.id

      LEFT JOIN doctors d
        ON a.doctor_id = d.id

      ORDER BY a.appointment_date DESC, a.id DESC
    `;

  db.query(sql, (err, results) => {
    if (err) {
      console.error("Appointments fetch error:", err);

      return res.status(500).json({
        success: false,
        message: "Unable to load appointments.",
      });
    }

    res.json({
      success: true,
      count: results.length,
      appointments: results,
    });
  });
});

// --------------------------------------------------
// ADMIN: UPDATE APPOINTMENT
// --------------------------------------------------

app.put("/api/admin/appointments/:id", verifyToken, adminOnly, (req, res) => {
  const appointmentId = Number(req.params.id);

  const { appointment_date, appointment_time, status } = req.body;

  const allowedStatuses = ["Pending", "Approved", "Rejected", "Rescheduled"];

  if (!Number.isInteger(appointmentId) || appointmentId < 1) {
    return res.status(400).json({
      success: false,
      message: "Invalid appointment ID.",
    });
  }

  if (!appointment_date || !/^\d{4}-\d{2}-\d{2}$/.test(appointment_date)) {
    return res.status(400).json({
      success: false,
      message: "A valid appointment date is required (YYYY-MM-DD).",
    });
  }

  if (!appointment_time || !String(appointment_time).trim()) {
    return res.status(400).json({
      success: false,
      message: "Appointment time is required.",
    });
  }

  if (!allowedStatuses.includes(status)) {
    return res.status(400).json({
      success: false,
      message: "Invalid appointment status.",
    });
  }

  db.query(
    "SELECT id FROM appointments WHERE id = ?",
    [appointmentId],
    (findError, rows) => {
      if (findError) {
        console.error(findError);

        return res.status(500).json({
          success: false,
          message: "Database error.",
        });
      }

      if (rows.length === 0) {
        return res.status(404).json({
          success: false,
          message: "Appointment not found.",
        });
      }

      db.query(
        `UPDATE appointments
           SET appointment_date = ?,
               appointment_time = ?,
               status = ?
           WHERE id = ?`,
        [
          appointment_date,
          String(appointment_time).trim(),
          status,
          appointmentId,
        ],
        (updateError) => {
          if (updateError) {
            console.error(updateError);

            return res.status(500).json({
              success: false,
              message: "Unable to update appointment.",
            });
          }

          res.json({
            success: true,
            message: "Appointment updated successfully.",
          });
        },
      );
    },
  );
});

// --------------------------------------------------
// ADMIN: SAVE APPOINTMENT NOTIFICATION
// --------------------------------------------------

app.post(
  "/api/admin/appointments/:id/notifications",
  verifyToken,
  adminOnly,
  async (req, res) => {
    const appointmentId = Number(req.params.id);
    const message = String(req.body.message || "").trim();

    if (!Number.isInteger(appointmentId) || appointmentId < 1) {
      return res.status(400).json({ success: false, message: "Invalid appointment ID." });
    }
    if (!message) {
      return res.status(400).json({ success: false, message: "Notification message is required." });
    }
    if (message.length > 5000) {
      return res.status(400).json({ success: false, message: "Message must be 5000 characters or fewer." });
    }

    const connection = await pdb.getConnection();
    try {
      await connection.beginTransaction();
      const [appointments] = await connection.query(
        "SELECT id, patient_id FROM appointments WHERE id = ? LIMIT 1",
        [appointmentId],
      );
      if (!appointments.length) {
        await connection.rollback();
        return res.status(404).json({ success: false, message: "Appointment not found." });
      }
      const patientId = appointments[0].patient_id;
      await connection.query(
        "INSERT INTO notifications (patient_id, appointment_id, message) VALUES (?, ?, ?)",
        [patientId, appointmentId, message],
      );
      await connection.query(
        "INSERT INTO appointment_notification_logs (appointment_id, patient_id, message) VALUES (?, ?, ?)",
        [appointmentId, patientId, message],
      );
      await connection.commit();
      res.status(201).json({
        success: true,
        message: "Notification delivered to the patient's MediCore dashboard.",
      });
    } catch (err) {
      await connection.rollback();
      console.error("Notification delivery failed:", err);
      res.status(500).json({ success: false, message: "Unable to deliver notification. Please try again." });
    } finally {
      connection.release();
    }
  },
);

// --------------------------------------------------
// PATIENT: IN-APP NOTIFICATIONS
// --------------------------------------------------
app.get("/api/patient/notifications", verifyToken, patientOnly, async (req, res) => {
  const [rows] = await pdb.query(
    `SELECT id, appointment_id, message, created_at, read_at
     FROM notifications WHERE patient_id = ?
     ORDER BY created_at DESC, id DESC LIMIT 100`,
    [req.user.id],
  );
  res.json({ success: true, count: rows.length, unread_count: rows.filter((n) => !n.read_at).length, notifications: rows });
});

app.put("/api/patient/notifications/:id/read", verifyToken, patientOnly, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) {
    return res.status(400).json({ success: false, message: "Invalid notification ID." });
  }
  const [result] = await pdb.query(
    "UPDATE notifications SET read_at = CURRENT_TIMESTAMP WHERE id = ? AND patient_id = ? AND read_at IS NULL",
    [id, req.user.id],
  );
  if (!result.affectedRows) {
    const [owned] = await pdb.query("SELECT id FROM notifications WHERE id = ? AND patient_id = ?", [id, req.user.id]);
    if (!owned.length) return res.status(404).json({ success: false, message: "Notification not found." });
  }
  res.json({ success: true, message: "Notification marked as read." });
});

// --------------------------------------------------
// ADMIN: GET NOTIFICATION LOG
// --------------------------------------------------

app.get("/api/admin/notifications", verifyToken, adminOnly, (req, res) => {
  const sql = `
      SELECT
        n.id,
        n.appointment_id,
        n.patient_id,
        n.message,
        n.created_at,
        CONCAT(
          COALESCE(u.first_name, ''),
          ' ',
          COALESCE(u.last_name, '')
        ) AS patient_name
      FROM appointment_notification_logs n
      LEFT JOIN users u
        ON n.patient_id = u.id
      ORDER BY n.created_at DESC, n.id DESC
    `;

  db.query(sql, (err, results) => {
    if (err) {
      console.error(err);

      return res.status(500).json({
        success: false,
        message: "Unable to load notification history.",
      });
    }

    res.json({
      success: true,
      count: results.length,
      notifications: results,
    });
  });
});

// --------------------------------------------------
// CURRENT USER
// --------------------------------------------------

app.get("/api/me", verifyToken, async (req, res) => {
  const [rows] = await pdb.query(
    "SELECT id, role, first_name, last_name, email, phone FROM users WHERE id = ?",
    [req.user.id],
  );

  if (!rows.length) {
    return res.status(404).json({ success: false, message: "User not found." });
  }

  const user = rows[0];
  let doctor = null;
  if (user.role === "doctor") doctor = await getDoctorForUser(user.id);

  res.json({ success: true, user, doctor });
});

// --------------------------------------------------
// PATIENT: APPOINTMENTS
// --------------------------------------------------

const APPOINTMENT_SLOTS = [
  "10:00 AM",
  "11:00 AM",
  "12:00 PM",
  "03:00 PM",
  "04:00 PM",
  "05:00 PM",
  "06:00 PM",
  "07:00 PM",
];

app.get(
  "/api/patient/appointments",
  verifyToken,
  patientOnly,
  async (req, res) => {
    const [rows] = await pdb.query(
      `SELECT a.id,
              DATE_FORMAT(a.appointment_date, '%Y-%m-%d') AS appointment_date,
              a.appointment_time,
              a.status,
              d.name AS doctor_name,
              d.speciality AS doctor_speciality
       FROM appointments a
       JOIN doctors d ON d.id = a.doctor_id
       WHERE a.patient_id = ?
       ORDER BY a.appointment_date DESC, a.id DESC`,
      [req.user.id],
    );

    res.json({ success: true, count: rows.length, appointments: rows });
  },
);

app.post(
  "/api/patient/appointments",
  verifyToken,
  patientOnly,
  async (req, res) => {
    const doctorId = Number(req.body.doctor_id);
    const date = String(req.body.appointment_date || "");
    const time = String(req.body.appointment_time || APPOINTMENT_SLOTS[0]);

    if (!Number.isInteger(doctorId) || doctorId < 1) {
      return res
        .status(400)
        .json({ success: false, message: "Please choose a doctor." });
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < todayString()) {
      return res.status(400).json({
        success: false,
        message: "Please choose a valid date (today or later).",
      });
    }

    if (!APPOINTMENT_SLOTS.includes(time)) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid appointment time." });
    }

    const [doctors] = await pdb.query(
      "SELECT id, is_available FROM doctors WHERE id = ?",
      [doctorId],
    );

    if (!doctors.length) {
      return res
        .status(404)
        .json({ success: false, message: "Doctor not found." });
    }

    if (!doctors[0].is_available) {
      return res.status(409).json({
        success: false,
        message: "This doctor is currently unavailable.",
      });
    }

    const [duplicate] = await pdb.query(
      `SELECT id FROM appointments
       WHERE patient_id = ? AND doctor_id = ? AND appointment_date = ?
         AND status IN ('Pending', 'Approved', 'Rescheduled')`,
      [req.user.id, doctorId, date],
    );

    if (duplicate.length) {
      return res.status(409).json({
        success: false,
        message: "You already have a request with this doctor on that date.",
      });
    }

    const [result] = await pdb.query(
      `INSERT INTO appointments
       (patient_id, doctor_id, appointment_date, appointment_time)
       VALUES (?, ?, ?, ?)`,
      [req.user.id, doctorId, date, time],
    );

    res.status(201).json({
      success: true,
      message: "Appointment request submitted.",
      id: result.insertId,
    });
  },
);

// --------------------------------------------------
// PATIENT: PRESCRIPTIONS
// --------------------------------------------------

app.get(
  "/api/patient/prescriptions",
  verifyToken,
  patientOnly,
  async (req, res) => {
    const [rows] = await pdb.query(
      `SELECT id, doctor_name,
              DATE_FORMAT(consultation_date, '%Y-%m-%d') AS consultation_date,
              diagnosis, details, advice
       FROM prescriptions
       WHERE patient_id = ?
       ORDER BY consultation_date DESC, id DESC`,
      [req.user.id],
    );

    res.json({ success: true, count: rows.length, prescriptions: rows });
  },
);

// --------------------------------------------------
// PATIENT: MEDICAL HISTORY
// --------------------------------------------------

app.get(
  "/api/patient/medical-history",
  verifyToken,
  patientOnly,
  async (req, res) => {
    const [[user]] = await pdb.query(
      "SELECT id, first_name, last_name, email, phone FROM users WHERE id = ?",
      [req.user.id],
    );

    const [profiles] = await pdb.query(
      "SELECT conditions, allergies, notes FROM patient_profiles WHERE patient_id = ?",
      [req.user.id],
    );

    const [history] = await pdb.query(
      `SELECT id,
              DATE_FORMAT(entry_date, '%Y-%m-%d') AS entry_date,
              title, description
       FROM medical_history
       WHERE patient_id = ?
       ORDER BY entry_date DESC, id DESC`,
      [req.user.id],
    );

    res.json({
      success: true,
      user,
      profile: profiles[0] || { conditions: null, allergies: null, notes: null },
      history,
    });
  },
);

// --------------------------------------------------
// PATIENT: DOCUMENTS
// --------------------------------------------------

const DOCUMENT_CATEGORIES = [
  "Prescription",
  "Medical Report",
  "Test Result",
  "Other Medical Document",
];
const MAX_DOCUMENT_BYTES = 5 * 1024 * 1024;

function detectMime(buffer) {
  if (buffer.length > 4 && buffer.slice(0, 4).toString("latin1") === "%PDF")
    return "application/pdf";
  if (
    buffer.length > 8 &&
    buffer.slice(0, 8).equals(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    )
  )
    return "image/png";
  if (buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8)
    return "image/jpeg";
  return null;
}

app.get(
  "/api/patient/documents",
  verifyToken,
  patientOnly,
  async (req, res) => {
    const [rows] = await pdb.query(
      `SELECT id, category,
              DATE_FORMAT(document_date, '%Y-%m-%d') AS document_date,
              file_name, mime_type, LENGTH(file_data) AS size, created_at
       FROM documents
       WHERE patient_id = ?
       ORDER BY created_at DESC, id DESC`,
      [req.user.id],
    );

    res.json({ success: true, count: rows.length, documents: rows });
  },
);

app.post(
  "/api/patient/documents",
  verifyToken,
  patientOnly,
  async (req, res) => {
    const { category, document_date, file_name, file_base64 } = req.body;

    if (!DOCUMENT_CATEGORIES.includes(category)) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid document category." });
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(document_date || ""))) {
      return res
        .status(400)
        .json({ success: false, message: "A valid document date is required." });
    }

    if (!file_base64 || typeof file_base64 !== "string") {
      return res
        .status(400)
        .json({ success: false, message: "No file was received." });
    }

    const buffer = Buffer.from(file_base64, "base64");

    if (!buffer.length || buffer.length > MAX_DOCUMENT_BYTES) {
      return res
        .status(400)
        .json({ success: false, message: "File size must not exceed 5 MB." });
    }

    // Trust the file's real content, not the type the browser claims
    const mime = detectMime(buffer);
    if (!mime) {
      return res.status(400).json({
        success: false,
        message: "Only JPG, PNG or PDF files are allowed.",
      });
    }

    const safeName =
      String(file_name || "document")
        .replace(/[^\w.\- ]/g, "_")
        .slice(0, 200) || "document";

    await pdb.query(
      `INSERT INTO documents
       (patient_id, category, document_date, file_name, mime_type, file_data)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [req.user.id, category, document_date, safeName, mime, buffer],
    );

    res
      .status(201)
      .json({ success: true, message: "Document uploaded successfully." });
  },
);

app.get(
  "/api/patient/documents/:id/file",
  verifyToken,
  patientOnly,
  async (req, res) => {
    const id = Number(req.params.id);
    const [rows] = await pdb.query(
      `SELECT file_name, mime_type, file_data
       FROM documents WHERE id = ? AND patient_id = ?`,
      [id, req.user.id],
    );

    if (!rows.length) {
      return res
        .status(404)
        .json({ success: false, message: "Document not found." });
    }

    res.setHeader("Content-Type", rows[0].mime_type);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader(
      "Content-Disposition",
      `inline; filename="${rows[0].file_name.replace(/"/g, "")}"`,
    );
    res.send(rows[0].file_data);
  },
);

// --------------------------------------------------
// DOCTOR: APPOINTMENTS
// --------------------------------------------------

app.get(
  "/api/doctor/appointments",
  verifyToken,
  doctorOnly,
  async (req, res) => {
    const doctor = await getDoctorForUser(req.user.id);
    if (!doctor) {
      return res
        .status(404)
        .json({ success: false, message: "Doctor profile not found." });
    }

    const [rows] = await pdb.query(
      `SELECT a.id, a.patient_id,
              DATE_FORMAT(a.appointment_date, '%Y-%m-%d') AS appointment_date,
              a.appointment_time, a.status,
              CONCAT(COALESCE(p.first_name, ''), ' ', COALESCE(p.last_name, ''))
                AS patient_name,
              d.speciality AS doctor_speciality
       FROM appointments a
       JOIN doctors d ON d.id = a.doctor_id
       LEFT JOIN users p ON p.id = a.patient_id
       WHERE a.doctor_id = ?
       ORDER BY a.appointment_date DESC, a.id DESC`,
      [doctor.id],
    );

    res.json({ success: true, count: rows.length, doctor, appointments: rows });
  },
);

app.put(
  "/api/doctor/appointments/:id/status",
  verifyToken,
  doctorOnly,
  async (req, res) => {
    const id = Number(req.params.id);
    const status = req.body.status;

    if (!Number.isInteger(id) || id < 1) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid appointment ID." });
    }

    if (!["Approved", "Rejected"].includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Status must be Approved or Rejected.",
      });
    }

    const doctor = await getDoctorForUser(req.user.id);
    if (!doctor) {
      return res
        .status(404)
        .json({ success: false, message: "Doctor profile not found." });
    }

    const [result] = await pdb.query(
      `UPDATE appointments SET status = ?
       WHERE id = ? AND doctor_id = ? AND status = 'Pending'`,
      [status, id, doctor.id],
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({
        success: false,
        message: "Pending appointment not found for this doctor.",
      });
    }

    res.json({ success: true, message: `Appointment ${status.toLowerCase()}.` });
  },
);

// --------------------------------------------------
// DOCTOR: FULL RECORDS FOR THEIR OWN PATIENTS
// --------------------------------------------------
async function doctorCanAccessPatient(doctorId, patientId) {
  const [links] = await pdb.query(
    `SELECT id FROM appointments
     WHERE doctor_id = ? AND patient_id = ? AND status <> 'Rejected'
     LIMIT 1`,
    [doctorId, patientId],
  );
  return links.length > 0;
}

app.get("/api/doctor/patients/:patientId/records", verifyToken, doctorOnly, async (req, res) => {
  const patientId = Number(req.params.patientId);
  if (!Number.isInteger(patientId) || patientId < 1) {
    return res.status(400).json({ success: false, message: "Invalid patient ID." });
  }
  const doctor = await getDoctorForUser(req.user.id);
  if (!doctor) return res.status(404).json({ success: false, message: "Doctor profile not found." });
  if (!(await doctorCanAccessPatient(doctor.id, patientId))) {
    return res.status(403).json({ success: false, message: "You can only view records of patients who have an appointment with you." });
  }

  const [[patient]] = await pdb.query(
    `SELECT id, first_name, last_name, email, phone, created_at
     FROM users WHERE id = ? AND role = 'patient'`, [patientId],
  );
  if (!patient) return res.status(404).json({ success: false, message: "Patient not found." });

  const [[profile]] = await pdb.query(
    "SELECT conditions, allergies, notes FROM patient_profiles WHERE patient_id = ?", [patientId],
  );
  const [history] = await pdb.query(
    `SELECT id, DATE_FORMAT(entry_date, '%Y-%m-%d') AS entry_date, title, description
     FROM medical_history WHERE patient_id = ? ORDER BY entry_date DESC, id DESC`, [patientId],
  );
  const [prescriptions] = await pdb.query(
    `SELECT id, doctor_name, DATE_FORMAT(consultation_date, '%Y-%m-%d') AS consultation_date,
            diagnosis, details, advice
     FROM prescriptions WHERE patient_id = ? ORDER BY consultation_date DESC, id DESC`, [patientId],
  );
  const [documents] = await pdb.query(
    `SELECT id, category, DATE_FORMAT(document_date, '%Y-%m-%d') AS document_date,
            file_name, mime_type, LENGTH(file_data) AS size, created_at
     FROM documents WHERE patient_id = ? ORDER BY document_date DESC, id DESC`, [patientId],
  );
  const [appointments] = await pdb.query(
    `SELECT a.id, DATE_FORMAT(a.appointment_date, '%Y-%m-%d') AS appointment_date,
            a.appointment_time, a.status, d.name AS doctor_name, d.speciality
     FROM appointments a JOIN doctors d ON d.id = a.doctor_id
     WHERE a.patient_id = ? ORDER BY a.appointment_date DESC, a.id DESC`, [patientId],
  );

  res.json({
    success: true, doctor: { id: doctor.id, name: doctor.name }, patient,
    profile: profile || { conditions: null, allergies: null, notes: null },
    history, prescriptions, documents, appointments,
  });
});

app.get("/api/doctor/patients/:patientId/documents/:documentId/file", verifyToken, doctorOnly, async (req, res) => {
  const patientId = Number(req.params.patientId);
  const documentId = Number(req.params.documentId);
  if (!Number.isInteger(patientId) || patientId < 1 || !Number.isInteger(documentId) || documentId < 1) {
    return res.status(400).json({ success: false, message: "Invalid patient or document ID." });
  }
  const doctor = await getDoctorForUser(req.user.id);
  if (!doctor || !(await doctorCanAccessPatient(doctor.id, patientId))) {
    return res.status(403).json({ success: false, message: "You are not authorized to access this patient's documents." });
  }
  const [rows] = await pdb.query(
    "SELECT file_name, mime_type, file_data FROM documents WHERE id = ? AND patient_id = ?",
    [documentId, patientId],
  );
  if (!rows.length) return res.status(404).json({ success: false, message: "Document not found." });
  res.setHeader("Content-Type", rows[0].mime_type);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Disposition", `inline; filename="${rows[0].file_name.replace(/"/g, "")}"`);
  res.send(rows[0].file_data);
});

// --------------------------------------------------
// DOCTOR: PATIENTS + PRESCRIPTIONS
// --------------------------------------------------

app.get("/api/doctor/patients", verifyToken, doctorOnly, async (req, res) => {
  const doctor = await getDoctorForUser(req.user.id);
  if (!doctor) {
    return res
      .status(404)
      .json({ success: false, message: "Doctor profile not found." });
  }

  const [rows] = await pdb.query(
    `SELECT DISTINCT u.id, u.first_name, u.last_name
     FROM appointments a
     JOIN users u ON u.id = a.patient_id
     WHERE a.doctor_id = ? AND a.status <> 'Rejected'
     ORDER BY u.first_name, u.last_name`,
    [doctor.id],
  );

  res.json({ success: true, doctor, patients: rows });
});

app.get(
  "/api/doctor/prescriptions",
  verifyToken,
  doctorOnly,
  async (req, res) => {
    const doctor = await getDoctorForUser(req.user.id);
    if (!doctor) {
      return res
        .status(404)
        .json({ success: false, message: "Doctor profile not found." });
    }

    const [rows] = await pdb.query(
      `SELECT id, patient_id,
              DATE_FORMAT(consultation_date, '%Y-%m-%d') AS consultation_date,
              diagnosis
       FROM prescriptions WHERE doctor_id = ?
       ORDER BY consultation_date DESC, id DESC`,
      [doctor.id],
    );

    res.json({ success: true, count: rows.length, prescriptions: rows });
  },
);

app.post(
  "/api/doctor/prescriptions",
  verifyToken,
  doctorOnly,
  async (req, res) => {
    const patientId = Number(req.body.patient_id);
    const date = String(req.body.consultation_date || "");
    const diagnosis = String(req.body.diagnosis || "").trim();
    const details = String(req.body.details || "").trim();
    const advice = String(req.body.advice || "").trim();

    if (!Number.isInteger(patientId) || patientId < 1) {
      return res
        .status(400)
        .json({ success: false, message: "Please select a patient." });
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return res
        .status(400)
        .json({ success: false, message: "A valid consultation date is required." });
    }

    if (!diagnosis) {
      return res.status(400).json({
        success: false,
        message: "Diagnosis / clinical notes are required.",
      });
    }

    const doctor = await getDoctorForUser(req.user.id);
    if (!doctor) {
      return res
        .status(404)
        .json({ success: false, message: "Doctor profile not found." });
    }

    // A doctor may only write for patients who booked with them
    const [link] = await pdb.query(
      `SELECT id FROM appointments
       WHERE doctor_id = ? AND patient_id = ? AND status <> 'Rejected' LIMIT 1`,
      [doctor.id, patientId],
    );

    if (!link.length) {
      return res.status(403).json({
        success: false,
        message: "This patient has no appointment with you.",
      });
    }

    await pdb.query(
      `INSERT INTO prescriptions
       (patient_id, doctor_id, doctor_name, consultation_date, diagnosis, details, advice)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [patientId, doctor.id, doctor.name, date, diagnosis, details, advice],
    );

    // Keep the patient's medical history in sync with the consultation
    await pdb.query(
      `INSERT INTO medical_history (patient_id, entry_date, title, description)
       VALUES (?, ?, ?, ?)`,
      [patientId, date, `Consultation with ${doctor.name}`, diagnosis],
    );

    res
      .status(201)
      .json({ success: true, message: "Prescription saved successfully." });
  },
);

// --------------------------------------------------
// START SERVER
// --------------------------------------------------

// Serve the website and API from this same Render web service.
// API routes above take priority; the remaining requests serve HTML/CSS/JS files.
app.use(express.static(require("path").join(__dirname, "public"), { extensions: ["html"] }));

// Catch-all error handler (async route errors land here in Express 5)
app.use((err, req, res, next) => {
  console.error(err);
  if (res.headersSent) return next(err);
  res.status(err.status || 500).json({
    success: false,
    message:
      err.type === "entity.too.large"
        ? "File is too large."
        : "Server error. Please try again.",
  });
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`MediCore running on port ${PORT}`);
});
