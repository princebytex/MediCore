-- Run this ONCE on your EXISTING database (do not run database.sql again,
-- it would insert the doctors/admin a second time).
-- If a statement says "Duplicate column name", that part is already done.

ALTER TABLE doctors
  ADD COLUMN availability_reason VARCHAR(255) NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS appointment_notification_logs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  appointment_id INT NOT NULL,
  patient_id INT NOT NULL,
  message TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (appointment_id) REFERENCES appointments(id),
  FOREIGN KEY (patient_id) REFERENCES users(id)
);


-- In-app patient notifications: run this once on an existing database.
-- If TiDB reports Duplicate column name, read_at is already present.
ALTER TABLE notifications
  ADD COLUMN read_at TIMESTAMP NULL DEFAULT NULL;
