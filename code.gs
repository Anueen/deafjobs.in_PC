"use strict";

// ==================================================
// DEAFJOBS.IN
// GOOGLE APPS SCRIPT BACKEND
// ==================================================

// ==================================================
// 1. CONFIGURATION
// ==================================================

const WEBSITE_URL = "https://deafjobs.in";

const FOLDER_ID = "1xS7FD0mSl-eIy0KCmf1bX-AMXd_44eZs";

const ADMIN_EMAIL = "deafinjobs@gmail.com";
const REPLY_EMAIL = "deafinjobs@gmail.com";

const SEND_ADMIN_EMAIL = true;
const SEND_CANDIDATE_EMAIL = true;
const SEND_CONTACT_EMAIL = true;

const MAX_FILE_SIZE = 10 * 1024 * 1024;
const MAX_TOTAL_SIZE = 30 * 1024 * 1024;
const MAX_REQUEST_SIZE = 42 * 1024 * 1024;
const MAX_EDUCATION_FILES = 5;

const MAX_EMAIL_ATTEMPTS = 3;
const MAX_EMAILS_PER_RUN = 10;

const PRIVACY_VERSION = "1.0";

const CANDIDATE_SHEET = "Candidates";
const CONTACT_SHEET = "Contact Messages";
const EMAIL_QUEUE_SHEET = "Email Queue";

const MIME_TYPES = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

const CANDIDATE_HEADERS = [
  "Timestamp",
  "Full Name",
  "WhatsApp",
  "Email",
  "City",
  "Job Role",
  "Experience",
  "Skills",
  "Education Documents",
  "UDID Certificate",
  "Aadhaar",
  "Resume",
  "Registration ID",
  "Terms Accepted",
  "Privacy Version",
  "Candidate Folder",
];

const CONTACT_HEADERS = [
  "Timestamp",
  "Name",
  "Email",
  "WhatsApp",
  "I am a",
  "Subject",
  "Message",
  "Message ID",
];

const EMAIL_HEADERS = [
  "Created At",
  "Email Type",
  "Recipient",
  "Payload",
  "Status",
  "Attempts",
  "Sent At",
  "Error",
  "Last Attempt",
];

// ==================================================
// 2. INITIAL SETUP
// RUN MANUALLY FROM GOOGLE APPS SCRIPT
// ==================================================

function setupDeafJobs() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  if (!ss) {
    throw new Error("Open Apps Script from your Google Sheets spreadsheet.");
  }

  PropertiesService.getScriptProperties().setProperty("SPREADSHEET_ID", ss.getId());

  const candidates = getOrCreateSheet(ss, CANDIDATE_SHEET, CANDIDATE_HEADERS);

  const contacts = getOrCreateSheet(ss, CONTACT_SHEET, CONTACT_HEADERS);

  getOrCreateSheet(ss, EMAIL_QUEUE_SHEET, EMAIL_HEADERS);

  // Preserve phone numbers as text.
  candidates.getRange("C:C").setNumberFormat("@");

  contacts.getRange("D:D").setNumberFormat("@");

  // Verify Google Drive access.
  const folder = DriveApp.getFolderById(FOLDER_ID);

  if (folder.getSharingAccess() !== DriveApp.Access.PRIVATE) {
    throw new Error("The document folder must not have public or link sharing enabled.");
  }

  // Request email authorization.
  MailApp.getRemainingDailyQuota();

  // Remove duplicate email triggers.
  ScriptApp.getProjectTriggers().forEach((trigger) => {
    if (trigger.getHandlerFunction() === "processEmailQueue") {
      ScriptApp.deleteTrigger(trigger);
    }
  });

  // Process emails every five minutes.
  ScriptApp.newTrigger("processEmailQueue").timeBased().everyMinutes(5).create();

  SpreadsheetApp.flush();

  console.log("DeafJobs.in setup completed successfully.");
}

// ==================================================
// 3. API HEALTH CHECK
// ==================================================

function doGet() {
  return jsonResponse({
    success: true,
    result: "success",
    service: "DeafJobs.in API",
    message: "Backend is running.",
  });
}

// ==================================================
// 4. MAIN POST REQUEST
// ==================================================

function doPost(e) {
  const startedAt = Date.now();

  try {
    if (!e || !e.postData || !e.postData.contents) {
      throw new ValidationError("No request data received.");
    }

    const rawData = e.postData.contents;

    if (rawData.length > MAX_REQUEST_SIZE) {
      throw new ValidationError("Request size exceeds the allowed limit.");
    }

    let data;

    try {
      data = JSON.parse(rawData);
    } catch {
      throw new ValidationError("Invalid request format.");
    }

    if (!data || typeof data !== "object" || Array.isArray(data)) {
      throw new ValidationError("Invalid request data.");
    }

    // Optional honeypot field.
    if (data.website) {
      throw new ValidationError("Unable to process this request.");
    }

    const ss = getSpreadsheet();

    let result;

    switch (data.formType) {
      case "candidate":
        result = handleCandidate(data, ss);
        break;

      case "contact":
        result = handleContact(data, ss);
        break;

      default:
        throw new ValidationError("Invalid form type.");
    }

    return jsonResponse({
      ...result,
      processingTime: Date.now() - startedAt,
    });
  } catch (error) {
    console.error("Request failed:", error.name);

    return jsonResponse({
      success: false,
      result: "error",
      message:
        error instanceof ValidationError
          ? error.message
          : "Unable to complete your request. Please contact DeafJobs.in if the problem continues.",
    });
  }
}

// ==================================================
// 5. CANDIDATE REGISTRATION
// ==================================================

function handleCandidate(data, ss) {
  const candidate = validateCandidate(data);

  const educationFiles = data.edu_docs;

  if (
    !Array.isArray(educationFiles) ||
    educationFiles.length === 0 ||
    educationFiles.length > MAX_EDUCATION_FILES
  ) {
    throw new ValidationError("Please upload between 1 and 5 education documents.");
  }

  const allFiles = [...educationFiles, data.udid_cert, data.aadhaar, data.resume];

  let totalSize = 0;

  allFiles.forEach((file) => {
    totalSize += validateFile(file);
  });

  if (totalSize > MAX_TOTAL_SIZE) {
    throw new ValidationError("Total document size must not exceed 30 MB.");
  }

  const sheet = ss.getSheetByName(CANDIDATE_SHEET);

  if (!sheet) {
    throw new Error("Candidates sheet not found.");
  }

  const parentFolder = DriveApp.getFolderById(FOLDER_ID);

  if (parentFolder.getSharingAccess() !== DriveApp.Access.PRIVATE) {
    throw new Error("Unsafe document folder sharing.");
  }

  // Prevent simultaneous duplicate registrations.
  const lock = LockService.getScriptLock();

  if (!lock.tryLock(10000)) {
    throw new ValidationError("The server is busy. Please try again shortly.");
  }

  let candidateFolder = null;
  let savedToSheet = false;

  const registrationId = "DJ-" + Utilities.getUuid().toUpperCase();

  try {
    if (candidateExists(sheet, candidate.whatsapp)) {
      throw new ValidationError(
        "This WhatsApp number is already registered. Please contact us to update your details.",
      );
    }

    // Use an ID instead of personal details in folder names.
    candidateFolder = parentFolder.createFolder(registrationId);

    const educationLinks = saveFilesToDrive(educationFiles, candidateFolder, "Education");

    const udidLink = saveSingleFileToDrive(data.udid_cert, candidateFolder, "UDID");

    const aadhaarLink = saveSingleFileToDrive(data.aadhaar, candidateFolder, "Aadhaar");

    const resumeLink = saveSingleFileToDrive(data.resume, candidateFolder, "Resume");

    sheet.appendRow([
      new Date(),
      safeCell(candidate.fullname),
      safeCell(candidate.whatsapp),
      safeCell(candidate.email || "N/A"),
      safeCell(candidate.city),
      safeCell(candidate.jobRole),
      safeCell(candidate.experience),
      safeCell(candidate.skills || "N/A"),
      educationLinks,
      udidLink,
      aadhaarLink,
      resumeLink,
      registrationId,
      true,
      PRIVACY_VERSION,
      candidateFolder.getUrl(),
    ]);

    savedToSheet = true;

    SpreadsheetApp.flush();
  } catch (error) {
    // Remove incomplete uploads.
    if (candidateFolder && !savedToSheet) {
      try {
        candidateFolder.setTrashed(true);
      } catch {
        console.error("Folder cleanup failed.");
      }
    }

    throw error;
  } finally {
    lock.releaseLock();
  }

  // Queue emails after registration is saved.
  let emailQueued = false;

  try {
    emailQueued = queueRegistrationEmails(ss, candidate, registrationId, candidateFolder.getUrl());
  } catch {
    console.error("Registration saved, but email queue failed.");
  }

  return {
    success: true,
    result: "success",
    type: "candidate",
    registrationId,
    emailQueued,
    message: "Registration successful.",
  };
}

// ==================================================
// 6. CANDIDATE VALIDATION
// ==================================================

function validateCandidate(data) {
  const candidate = {
    fullname: validateText(data.fullname, "Full name", 150),

    whatsapp: normalizePhone(data.whatsapp, true),

    email: validateEmail(data.email, false),

    city: validateText(data.city, "City", 100),

    jobRole: validateText(data.jobRole, "Job preference", 150),

    experience: validateText(data.experience, "Experience", 100),

    skills: validateText(data.skills, "Skills", 2000, false),
  };

  if (data.terms !== true) {
    throw new ValidationError("Please accept the Terms and Privacy Policy.");
  }

  return candidate;
}

// ==================================================
// 7. DUPLICATE CANDIDATE CHECK
// ==================================================

function candidateExists(sheet, whatsapp) {
  const lastRow = sheet.getLastRow();

  if (lastRow < 2) return false;

  const numbers = sheet.getRange(2, 3, lastRow - 1, 1).getDisplayValues();

  return numbers.some((row) => {
    const existing = String(row[0])
      .replace(/\D/g, "")
      .replace(/^91(?=\d{10}$)/, "");

    return existing === whatsapp;
  });
}

// ==================================================
// 8. CONTACT FORM
// ==================================================

function handleContact(data, ss) {
  const contact = {
    name: validateText(data.name, "Name", 150),

    email: validateEmail(data.email, true),

    whatsapp: normalizePhone(data.whatsapp, false),

    userRole: validateText(data.userRole, "Your role", 100),

    subject: validateText(data.subject, "Subject", 200),

    message: validateText(data.message, "Message", 5000),
  };

  const sheet = ss.getSheetByName(CONTACT_SHEET);

  if (!sheet) {
    throw new Error("Contact Messages sheet not found.");
  }

  const messageId = "MSG-" + Utilities.getUuid().toUpperCase();

  const lock = LockService.getScriptLock();

  if (!lock.tryLock(10000)) {
    throw new ValidationError("The server is busy. Please try again shortly.");
  }

  try {
    sheet.appendRow([
      new Date(),
      safeCell(contact.name),
      safeCell(contact.email),
      safeCell(contact.whatsapp || "N/A"),
      safeCell(contact.userRole),
      safeCell(contact.subject),
      safeCell(contact.message),
      messageId,
    ]);

    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }

  let emailQueued = false;

  if (SEND_CONTACT_EMAIL) {
    try {
      emailQueued = queueEmails(ss, [
        createEmailRow("contact", ADMIN_EMAIL, {
          name: contact.name,
          userRole: contact.userRole,
          subject: contact.subject,
          messageId,
          sheetUrl: ss.getUrl(),
        }),
      ]);
    } catch {
      console.error("Contact message saved, but email queue failed.");
    }
  }

  return {
    success: true,
    result: "success",
    type: "contact",
    messageId,
    emailQueued,
    message: "Message received successfully.",
  };
}

// ==================================================
// 9. DOCUMENT VALIDATION
// ==================================================

function validateFile(fileObj) {
  if (
    !fileObj ||
    typeof fileObj !== "object" ||
    typeof fileObj.name !== "string" ||
    typeof fileObj.data !== "string" ||
    !fileObj.name.trim() ||
    !fileObj.data
  ) {
    throw new ValidationError("A required document is missing.");
  }

  if (fileObj.name.length > 255) {
    throw new ValidationError("Document filename is too long.");
  }

  const extension = getFileExtension(fileObj.name);

  if (!Object.prototype.hasOwnProperty.call(MIME_TYPES, extension)) {
    throw new ValidationError("Unsupported file type. Use PDF, JPG, PNG, DOC or DOCX.");
  }

  const base64 = fileObj.data;

  const maxEncodedSize = Math.ceil(MAX_FILE_SIZE / 3) * 4;

  if (base64.length > maxEncodedSize) {
    throw new ValidationError("Each document must not exceed 10 MB.");
  }

  if (base64.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) {
    throw new ValidationError("Invalid document encoding.");
  }

  const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;

  const size = (base64.length * 3) / 4 - padding;

  if (size <= 0 || size > MAX_FILE_SIZE) {
    throw new ValidationError("Invalid document size.");
  }

  return size;
}

// ==================================================
// 10. FILE SIGNATURE VALIDATION
// ==================================================

function validateFileSignature(bytes, extension) {
  const signatures = {
    pdf: [0x25, 0x50, 0x44, 0x46, 0x2d],

    jpg: [0xff, 0xd8, 0xff],

    jpeg: [0xff, 0xd8, 0xff],

    png: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],

    doc: [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1],

    docx: [0x50, 0x4b, 0x03, 0x04],
  };

  const expected = signatures[extension];

  if (!expected || bytes.length < expected.length) {
    throw new ValidationError("Invalid document content.");
  }

  const matches = expected.every((value, index) => (bytes[index] & 0xff) === value);

  if (!matches) {
    throw new ValidationError("The document content does not match its file type.");
  }
}

// ==================================================
// 11. SAVE FILE TO GOOGLE DRIVE
// ==================================================

function saveSingleFileToDrive(fileObj, folder, label) {
  validateFile(fileObj);

  const extension = getFileExtension(fileObj.name);

  let bytes;

  try {
    bytes = Utilities.base64Decode(fileObj.data);
  } catch {
    throw new ValidationError("Unable to read an uploaded document.");
  }

  if (bytes.length === 0 || bytes.length > MAX_FILE_SIZE) {
    throw new ValidationError("Invalid decoded document size.");
  }

  validateFileSignature(bytes, extension);

  const fileName = cleanFileName(label || "Document") + "." + extension;

  const blob = Utilities.newBlob(bytes, MIME_TYPES[extension], fileName);

  const file = folder.createFile(blob);

  // Never enable public or anyone-with-link sharing.

  return file.getUrl();
}

// ==================================================
// 12. SAVE MULTIPLE FILES
// ==================================================

function saveFilesToDrive(fileArray, folder, label) {
  return fileArray
    .map((fileObj, index) => {
      return saveSingleFileToDrive(fileObj, folder, label + "-" + (index + 1));
    })
    .join("\n");
}

// ==================================================
// 13. REGISTRATION EMAIL QUEUE
// ==================================================

function queueRegistrationEmails(ss, data, registrationId, folderUrl) {
  const rows = [];

  if (SEND_ADMIN_EMAIL) {
    rows.push(
      createEmailRow("admin", ADMIN_EMAIL, {
        fullname: data.fullname,
        city: data.city,
        jobRole: data.jobRole,
        experience: data.experience,
        registrationId,
        sheetUrl: ss.getUrl(),
        folderUrl,
      }),
    );
  }

  if (SEND_CANDIDATE_EMAIL && isValidEmail(data.email)) {
    rows.push(
      createEmailRow("candidate", data.email, {
        fullname: data.fullname,
        registrationId,
      }),
    );
  }

  return queueEmails(ss, rows);
}

// ==================================================
// 14. EMAIL QUEUE HELPERS
// ==================================================

function createEmailRow(type, recipient, payload) {
  return [new Date(), type, safeCell(recipient), JSON.stringify(payload), "Pending", 0, "", "", ""];
}

function queueEmails(ss, rows) {
  if (!rows.length) return false;

  const sheet = ss.getSheetByName(EMAIL_QUEUE_SHEET);

  if (!sheet) {
    throw new Error("Email Queue sheet not found.");
  }

  const lock = LockService.getScriptLock();

  lock.waitLock(10000);

  try {
    sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, EMAIL_HEADERS.length).setValues(rows);

    SpreadsheetApp.flush();

    return true;
  } finally {
    lock.releaseLock();
  }
}

// ==================================================
// 15. BACKGROUND EMAIL PROCESSOR
// RUNS AUTOMATICALLY EVERY FIVE MINUTES
// ==================================================

function processEmailQueue() {
  const lock = LockService.getScriptLock();

  if (!lock.tryLock(1000)) return;

  try {
    const ss = getSpreadsheet();

    const queue = ss.getSheetByName(EMAIL_QUEUE_SHEET);

    if (!queue || queue.getLastRow() < 2) {
      return;
    }

    const rows = queue.getDataRange().getValues();

    let remainingQuota = MailApp.getRemainingDailyQuota();

    let processed = 0;

    const startedAt = Date.now();

    for (let i = 1; i < rows.length; i++) {
      if (
        remainingQuota <= 0 ||
        processed >= MAX_EMAILS_PER_RUN ||
        Date.now() - startedAt > 240000
      ) {
        break;
      }

      const row = rows[i];

      const emailType = row[1];
      const recipient = String(row[2]).trim();
      const payload = row[3];
      const status = row[4];
      const attempts = Number(row[5]) || 0;
      const lastAttempt = row[8];

      const rowNumber = i + 1;

      // Interrupted sending may have delivered an email.
      // Require manual review instead of blindly resending.
      if (status === "Sending") {
        const lastTime = lastAttempt instanceof Date ? lastAttempt.getTime() : 0;

        if (Date.now() - lastTime > 15 * 60 * 1000) {
          queue
            .getRange(rowNumber, 5, 1, 4)
            .setValues([["Review", attempts, "", "Previous delivery could not be confirmed."]]);
        }

        continue;
      }

      if (status !== "Pending") continue;

      if (attempts >= MAX_EMAIL_ATTEMPTS) {
        queue.getRange(rowNumber, 5).setValue("Failed");

        continue;
      }

      const recipients = recipient
        .split(",")
        .map((email) => email.trim())
        .filter(Boolean);

      if (!recipients.length || !recipients.every(isValidEmail)) {
        queue
          .getRange(rowNumber, 5, 1, 4)
          .setValues([["Failed", attempts, "", "Invalid recipient."]]);

        continue;
      }

      if (recipients.length > remainingQuota) {
        continue;
      }

      processed++;

      queue.getRange(rowNumber, 5, 1, 5).setValues([["Sending", attempts + 1, "", "", new Date()]]);

      SpreadsheetApp.flush();

      let sent = false;

      try {
        const data = JSON.parse(payload);

        switch (emailType) {
          case "admin":
            sendAdminEmail(recipient, data);
            break;

          case "candidate":
            sendCandidateEmail(recipient, data);
            break;

          case "contact":
            sendContactEmail(recipient, data);
            break;

          default:
            throw new Error("Unknown email type.");
        }

        sent = true;

        remainingQuota -= recipients.length;
      } catch {
        const nextStatus = attempts + 1 >= MAX_EMAIL_ATTEMPTS ? "Failed" : "Pending";

        queue
          .getRange(rowNumber, 5, 1, 4)
          .setValues([[nextStatus, attempts + 1, "", "Email sending failed."]]);

        console.error("Email sending failed.");
      }

      if (sent) {
        // Keep Sending status if this update fails.
        // This avoids automatically sending a second email.
        queue.getRange(rowNumber, 5, 1, 4).setValues([["Sent", attempts + 1, new Date(), ""]]);

        SpreadsheetApp.flush();

        // Remove personal payload after successful delivery.
        queue.getRange(rowNumber, 4).clearContent();
      }
    }
  } finally {
    lock.releaseLock();
  }
}

// ==================================================
// 16. ADMIN EMAIL NOTIFICATION
// ==================================================

function sendAdminEmail(recipient, data) {
  const content = `
    <h2 style="margin:0 0 16px;color:#0f172a;">
      New candidate registered!
    </h2>

    <p style="color:#475569;line-height:1.7;">
      A new candidate has successfully registered
      on DeafJobs.in.
    </p>

    <table style="
      width:100%;
      border-collapse:collapse;
      background:#f8fafc;
      font-size:14px;
    ">
      ${emailRow("Registration ID", data.registrationId)}
      ${emailRow("Full Name", data.fullname)}
      ${emailRow("City", data.city)}
      ${emailRow("Job Preference", data.jobRole)}
      ${emailRow("Experience", data.experience)}
      ${emailRow("Status", "New registration")}
    </table>

    <div style="margin-top:24px;">
      ${emailButton("Open Google Sheets", data.sheetUrl)}

      ${emailButton("View Candidate Documents", data.folderUrl)}
    </div>

    <p style="
      font-size:12px;
      color:#64748b;
      line-height:1.7;
      margin-top:24px;
    ">
      Candidate information is confidential.
      Please do not forward or publicly share
      personal documents.
    </p>
  `;

  MailApp.sendEmail({
    to: recipient,

    subject: "New Candidate Registration | DeafJobs.in",

    name: "DeafJobs.in",

    replyTo: REPLY_EMAIL,

    body:
      "A new candidate has registered.\n\n" +
      "Registration ID: " +
      data.registrationId +
      "\n" +
      "Name: " +
      data.fullname +
      "\n" +
      "City: " +
      data.city +
      "\n" +
      "Job preference: " +
      data.jobRole +
      "\n\n" +
      "Google Sheets: " +
      data.sheetUrl,

    htmlBody: emailTemplate("Candidate Registration", content),
  });
}

// ==================================================
// 17. CANDIDATE CONFIRMATION EMAIL
// ==================================================

function sendCandidateEmail(recipient, data) {
  if (!isValidEmail(recipient)) {
    throw new Error("Invalid recipient.");
  }

  const name = escapeHtml(data.fullname);

  const content = `
    <div style="text-align:center;">

      <div style="
        width:72px;
        height:72px;
        line-height:72px;
        border-radius:50%;
        background:#dcfce7;
        color:#15803d;
        font-size:36px;
        margin:0 auto 20px;
      ">
        &#10003;
      </div>

      <h2 style="color:#0f172a;">
        Registration successful!
      </h2>

    </div>

    <p style="color:#334155;line-height:1.7;">
      Hello ${name},
    </p>

    <p style="color:#334155;line-height:1.7;">
      Thank you for registering with DeafJobs.in.
      We have received your application successfully.
    </p>

    <div style="
      background:#f8fafc;
      padding:16px;
      border:1px solid #e2e8f0;
      border-radius:12px;
      text-align:center;
      margin:24px 0;
    ">
      <p style="
        margin:0;
        font-size:13px;
        color:#64748b;
      ">
        Your Registration ID
      </p>

      <p style="
        margin:8px 0 0;
        font-size:16px;
        font-weight:bold;
        color:#1d4ed8;
        overflow-wrap:anywhere;
      ">
        ${escapeHtml(data.registrationId)}
      </p>
    </div>

    <div style="
      background:#eff6ff;
      padding:20px;
      border-radius:12px;
      margin:24px 0;
    ">
      <h3 style="
        color:#1e40af;
        margin-top:0;
      ">
        What happens next?
      </h3>

      <p style="
        color:#334155;
        line-height:1.8;
      ">
        1. Our team will review your details.<br>
        2. We will look for suitable job opportunities.<br>
        3. We will contact you through WhatsApp or email.
      </p>
    </div>

    <p style="color:#475569;line-height:1.7;">
      Registration is completely free.
      Registration does not guarantee a job.
    </p>

    ${emailButton("Explore Jobs", WEBSITE_URL + "/jobs.html")}

    <p style="
      text-align:center;
      font-size:14px;
      color:#475569;
      margin-top:24px;
    ">
      Need help?

      <a
        href="${WEBSITE_URL}/contact.html"
        style="color:#1d4ed8;"
      >
        Contact us by text
      </a>
    </p>

    <p style="color:#334155;line-height:1.7;">
      Best wishes,<br>
      <strong>Team DeafJobs.in</strong>
    </p>
  `;

  MailApp.sendEmail({
    to: recipient,

    subject: "Registration Successful | DeafJobs.in",

    name: "DeafJobs.in",

    replyTo: REPLY_EMAIL,

    body:
      "Hello " +
      data.fullname +
      ",\n\n" +
      "Thank you for registering with DeafJobs.in.\n" +
      "Your application has been received.\n\n" +
      "Registration ID: " +
      data.registrationId +
      "\n\n" +
      "We will contact you through WhatsApp or email " +
      "when suitable opportunities become available.\n\n" +
      "Team DeafJobs.in",

    htmlBody: emailTemplate("Equal Opportunity. Better Tomorrow.", content),
  });
}

// ==================================================
// 18. CONTACT EMAIL NOTIFICATION
// ==================================================

function sendContactEmail(recipient, data) {
  const content = `
    <h2 style="margin:0 0 16px;color:#0f172a;">
      New contact message
    </h2>

    <p style="color:#475569;line-height:1.7;">
      Someone has submitted a message through
      the DeafJobs.in contact page.
    </p>

    <table style="
      width:100%;
      border-collapse:collapse;
      background:#f8fafc;
      font-size:14px;
    ">
      ${emailRow("Message ID", data.messageId)}
      ${emailRow("Name", data.name)}
      ${emailRow("Role", data.userRole)}
      ${emailRow("Subject", data.subject)}
    </table>

    ${emailButton("View Contact Messages", data.sheetUrl)}

    <p style="
      color:#64748b;
      font-size:13px;
      line-height:1.7;
    ">
      Open Google Sheets to read the complete
      message and contact details.
    </p>
  `;

  MailApp.sendEmail({
    to: recipient,

    subject: "New Contact Message | DeafJobs.in",

    name: "DeafJobs.in",

    replyTo: REPLY_EMAIL,

    body:
      "A new contact message has been received.\n\n" +
      "Name: " +
      data.name +
      "\n" +
      "Subject: " +
      data.subject +
      "\n" +
      "Message ID: " +
      data.messageId +
      "\n\n" +
      "Google Sheets: " +
      data.sheetUrl,

    htmlBody: emailTemplate("Contact Messages", content),
  });
}

// ==================================================
// 19. SHARED HTML EMAIL TEMPLATE
// ==================================================

function emailTemplate(subtitle, content) {
  return `
    <!DOCTYPE html>
    <html lang="en">
      <head>
        <meta charset="UTF-8">
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1.0"
        >
      </head>

      <body style="
        margin:0;
        padding:0;
        background:#f1f5f9;
        font-family:Arial,Helvetica,sans-serif;
      ">

        <table
          role="presentation"
          width="100%"
          cellspacing="0"
          cellpadding="0"
          style="background:#f1f5f9;"
        >
          <tr>
            <td
              align="center"
              style="padding:24px 12px;"
            >

              <table
                role="presentation"
                width="100%"
                cellspacing="0"
                cellpadding="0"
                style="
                  max-width:600px;
                  background:#ffffff;
                  border:1px solid #e2e8f0;
                  border-radius:16px;
                  overflow:hidden;
                "
              >

                <tr>
                  <td style="
                    background:#1d4ed8;
                    padding:32px 20px;
                    text-align:center;
                  ">

                    <h1 style="
                      margin:0;
                      color:#ffffff;
                      font-size:28px;
                    ">
                      DeafJobs.in
                    </h1>

                    <p style="
                      color:#dbeafe;
                      font-size:14px;
                      margin:10px 0 0;
                    ">
                      ${escapeHtml(subtitle)}
                    </p>

                  </td>
                </tr>

                <tr>
                  <td style="padding:28px 22px;">
                    ${content}
                  </td>
                </tr>

                <tr>
                  <td style="
                    background:#0f172a;
                    padding:24px 20px;
                    text-align:center;
                    color:#cbd5e1;
                    font-size:12px;
                    line-height:1.8;
                  ">

                    &copy; ${new Date().getFullYear()}
                    DeafJobs.in

                    <br>

                    Connecting Deaf Talent
                    with Opportunities

                    <br>

                    <a
                      href="${WEBSITE_URL}"
                      style="color:#93c5fd;"
                    >
                      deafjobs.in
                    </a>

                    &nbsp; | &nbsp;

                    <a
                      href="${WEBSITE_URL}/privacy.html"
                      style="color:#93c5fd;"
                    >
                      Privacy Policy
                    </a>

                  </td>
                </tr>

              </table>

            </td>
          </tr>
        </table>

      </body>
    </html>
  `;
}

// ==================================================
// 20. EMAIL UI COMPONENTS
// ==================================================

function emailRow(label, value) {
  return `
    <tr>
      <td style="
        padding:12px;
        border-bottom:1px solid #e2e8f0;
        color:#64748b;
        vertical-align:top;
      ">
        ${escapeHtml(label)}
      </td>

      <td style="
        padding:12px;
        border-bottom:1px solid #e2e8f0;
        color:#0f172a;
        font-weight:bold;
        overflow-wrap:anywhere;
        vertical-align:top;
      ">
        ${escapeHtml(value || "Not provided")}
      </td>
    </tr>
  `;
}

function emailButton(label, url) {
  return `
    <a
      href="${escapeHtml(url)}"
      style="
        display:block;
        background:#1d4ed8;
        color:#ffffff;
        text-align:center;
        text-decoration:none;
        padding:15px;
        border-radius:10px;
        font-weight:bold;
        margin:12px 0;
      "
    >
      ${escapeHtml(label)}
    </a>
  `;
}

// ==================================================
// 21. GOOGLE SHEETS HELPERS
// ==================================================

function getSpreadsheet() {
  const spreadsheetId = PropertiesService.getScriptProperties().getProperty("SPREADSHEET_ID");

  if (!spreadsheetId) {
    throw new Error("Run setupDeafJobs first.");
  }

  return SpreadsheetApp.openById(spreadsheetId);
}

function getOrCreateSheet(ss, name, headers) {
  let sheet = ss.getSheetByName(name);

  if (!sheet) {
    sheet = ss.insertSheet(name);
  }

  if (sheet.getMaxColumns() < headers.length) {
    sheet.insertColumnsAfter(sheet.getMaxColumns(), headers.length - sheet.getMaxColumns());
  }

  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  } else {
    const existing = sheet.getRange(1, 1, 1, headers.length).getDisplayValues()[0];

    // Check existing columns before adding new headers.
    headers.forEach((header, index) => {
      if (existing[index] && existing[index] !== header) {
        throw new Error("Unexpected column in " + name + ": " + existing[index]);
      }
    });

    headers.forEach((header, index) => {
      if (!existing[index]) {
        sheet.getRange(1, index + 1).setValue(header);
      }
    });
  }

  sheet.setFrozenRows(1);

  sheet
    .getRange(1, 1, 1, headers.length)
    .setBackground("#1d4ed8")
    .setFontColor("#ffffff")
    .setFontWeight("bold")
    .setWrap(true);

  sheet.setRowHeight(1, 40);

  return sheet;
}

// ==================================================
// 22. TEXT VALIDATION HELPERS
// ==================================================

function validateText(value, label, maxLength, required = true) {
  if (value == null) value = "";

  if (typeof value !== "string") {
    throw new ValidationError(label + " is invalid.");
  }

  const text = value.trim();

  if (required && !text) {
    throw new ValidationError(label + " is required.");
  }

  if (text.length > maxLength) {
    throw new ValidationError(label + " must not exceed " + maxLength + " characters.");
  }

  return text;
}

function normalizePhone(value, required = true) {
  let phone = String(value || "").trim();

  if (!required && (!phone || phone.toUpperCase() === "N/A")) {
    return "";
  }

  phone = phone.replace(/[\s()-]/g, "");

  phone = phone.replace(/^(?:\+91|91)(?=\d{10}$)/, "");

  if (!/^[0-9]{10}$/.test(phone)) {
    throw new ValidationError("Enter a valid 10-digit WhatsApp number.");
  }

  return phone;
}

function validateEmail(value, required = true) {
  const email = validateText(value, "Email address", 254, required);

  if (email && !isValidEmail(email)) {
    throw new ValidationError("Enter a valid email address.");
  }

  return email;
}

function isValidEmail(value) {
  if (typeof value !== "string") {
    return false;
  }

  const email = value.trim();

  return (
    email.length <= 254 &&
    !/^[=+\-@]/.test(email) &&
    /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email)
  );
}

// ==================================================
// 23. SECURITY HELPERS
// ==================================================

function safeCell(value) {
  const text = String(value ?? "").trim();

  // Prevent spreadsheet formula injection.
  if (/^[=+\-@]/.test(text)) {
    return "'" + text;
  }

  return text;
}

function cleanFileName(value) {
  return String(value || "Document")
    .replace(/[\\/:*?"<>|\r\n]/g, "_")
    .trim()
    .slice(0, 150);
}

function getFileExtension(fileName) {
  return String(fileName).split(".").pop().toLowerCase();
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// ==================================================
// 24. VALIDATION ERROR
// ==================================================

class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = "ValidationError";
  }
}

// ==================================================
// 25. JSON RESPONSE
// ==================================================

function jsonResponse(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(
    ContentService.MimeType.JSON,
  );
}

// ==================================================
// 26. TEST ADMIN EMAIL
// RUN MANUALLY IF REQUIRED
// ==================================================

function testAdminEmail() {
  const ss = getSpreadsheet();

  sendAdminEmail(ADMIN_EMAIL, {
    fullname: "Test Candidate",
    city: "Chandigarh",
    jobRole: "Graphic Designer",
    experience: "Fresher",
    registrationId: "DJ-TEST-001",
    sheetUrl: ss.getUrl(),
    folderUrl: DriveApp.getFolderById(FOLDER_ID).getUrl(),
  });

  console.log("Admin test email sent.");
}

// ==================================================
// 27. TEST CANDIDATE EMAIL
// CHANGE TEST EMAIL BEFORE RUNNING
// ==================================================

function testCandidateEmail() {
  sendCandidateEmail(REPLY_EMAIL, {
    fullname: "Test Candidate",
    registrationId: "DJ-TEST-001",
  });

  console.log("Candidate test email sent.");
}

// ==================================================
// 28. TEST BACKEND CONNECTION
// ==================================================

function testBackend() {
  const ss = getSpreadsheet();

  const folder = DriveApp.getFolderById(FOLDER_ID);

  console.log(
    JSON.stringify({
      spreadsheet: ss.getName(),

      candidatesSheet: Boolean(ss.getSheetByName(CANDIDATE_SHEET)),

      contactSheet: Boolean(ss.getSheetByName(CONTACT_SHEET)),

      emailQueue: Boolean(ss.getSheetByName(EMAIL_QUEUE_SHEET)),

      driveFolder: folder.getName(),

      privateSharing: folder.getSharingAccess() === DriveApp.Access.PRIVATE,

      remainingEmailQuota: MailApp.getRemainingDailyQuota(),
    }),
  );
}

// ==================================================
// END OF DEAFJOBS.IN BACKEND
// ==================================================
