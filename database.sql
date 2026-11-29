CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  role ENUM('patient','doctor','admin') NOT NULL,
  first_name VARCHAR(80) NOT NULL,
  last_name VARCHAR(80) NOT NULL DEFAULT '',
  email VARCHAR(150) NOT NULL UNIQUE,
  phone VARCHAR(20),
  password_hash VARCHAR(255) NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS doctors (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NULL UNIQUE,
  name VARCHAR(150) NOT NULL,
  speciality VARCHAR(100) NOT NULL,
  qualification VARCHAR(255),
  chamber_time VARCHAR(60),
  profile_url VARCHAR(255),
  is_available TINYINT(1) NOT NULL DEFAULT 1,
  unavailable_reason VARCHAR(255) NOT NULL DEFAULT '',
  availability_reason VARCHAR(255) NOT NULL DEFAULT '',
  FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS appointments (
  id INT AUTO_INCREMENT PRIMARY KEY,
  patient_id INT NOT NULL,
  doctor_id INT NOT NULL,
  appointment_date DATE NOT NULL,
  appointment_time VARCHAR(20) NOT NULL DEFAULT '10:00 AM',
  status ENUM('Pending','Approved','Rejected','Rescheduled') NOT NULL DEFAULT 'Pending',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (patient_id) REFERENCES users(id),
  FOREIGN KEY (doctor_id) REFERENCES doctors(id)
);

CREATE TABLE IF NOT EXISTS prescriptions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  patient_id INT NOT NULL,
  doctor_id INT NULL,
  doctor_name VARCHAR(150) NOT NULL,
  consultation_date DATE NOT NULL,
  diagnosis TEXT,
  details TEXT,
  advice TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (patient_id) REFERENCES users(id),
  FOREIGN KEY (doctor_id) REFERENCES doctors(id)
);

CREATE TABLE IF NOT EXISTS patient_profiles (
  patient_id INT PRIMARY KEY,
  conditions TEXT,
  allergies TEXT,
  notes TEXT,
  FOREIGN KEY (patient_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS medical_history (
  id INT AUTO_INCREMENT PRIMARY KEY,
  patient_id INT NOT NULL,
  entry_date DATE NOT NULL,
  title VARCHAR(150) NOT NULL,
  description TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (patient_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS documents (
  id INT AUTO_INCREMENT PRIMARY KEY,
  patient_id INT NOT NULL,
  category VARCHAR(60) NOT NULL,
  document_date DATE NOT NULL,
  file_name VARCHAR(255) NOT NULL,
  mime_type VARCHAR(60) NOT NULL,
  file_data LONGBLOB NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (patient_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS notifications (
  id INT AUTO_INCREMENT PRIMARY KEY,
  patient_id INT NOT NULL,
  appointment_id INT NULL,
  message TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (patient_id) REFERENCES users(id),
  FOREIGN KEY (appointment_id) REFERENCES appointments(id)
);

CREATE TABLE IF NOT EXISTS appointment_notification_logs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  appointment_id INT NOT NULL,
  patient_id INT NOT NULL,
  message TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (appointment_id) REFERENCES appointments(id),
  FOREIGN KEY (patient_id) REFERENCES users(id)
);

INSERT INTO doctors (name, speciality, qualification, chamber_time, profile_url) VALUES
('Prof. Dr. Md. Mahabubul Islam Majumder', 'Medicine', 'FCPS (Medicine), FRCP (Glasgow)', '03:00 PM onwards', 'https://www.modernhospitalcomilla.com/doctors/prof-dr-md-mahabubul-islam-majumder'),
('Dr. Taslima Bhuiya (Toma)', 'Endocrinology', 'MBBS, BCS (Health), DEM (Endocrinology), FCPS (Endocrinology – FP)', '04:00 PM onwards', 'https://www.modernhospitalcomilla.com/doctors/dr-taslima-bhuiya-toma'),
('Dr. S. M. Ali Hasan', 'Gastroenterology', 'MBBS, BCS (Health), MD (Gastroenterology)', '02:30 PM onwards', 'https://www.modernhospitalcomilla.com/doctors/dr-s-m-ali-hasan'),
('Dr. Nargis Akter', 'Gynecology & Obstetrics', 'MBBS, BCS (Health), MCPS (Gynaecology), DGO', '03:00 PM – 07:00 PM', 'https://www.modernhospitalcomilla.com/doctors/dr-nargis-akter'),
('Dr. Nishat Jahan', 'Infertility', 'MBBS, BCS (Health), MS (Reproductive Endocrinology & Infertility – BSMMU), MRCOG (London – FP), CMU', '02:30 PM onwards', 'https://www.modernhospitalcomilla.com/doctors/dr-nishat-jahan'),
('Prof. Dr. Md. Belal Hossain', 'Cardiology', 'MBBS, MD (Cardiology)', 'Not provided', 'https://www.modernhospitalcomilla.com/doctors/dr-md-belal-hossain');

INSERT INTO users (role, first_name, last_name, email, phone, password_hash) VALUES
('admin', 'Administrator', '', 'admin@medicore.com', NULL, '$2b$10$FPzA0aD2Y1G0qiMx7IdUW.GppJk9uxkJA7bXDAAXIwiZOGQXDT6wC');