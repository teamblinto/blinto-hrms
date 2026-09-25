import PDFDocument from 'pdfkit';

/**
 * The certificate's own copy of a leave request, as the letter states it.
 *
 * Plain dates rather than instants: every value here is printed, and a timezone conversion
 * inside a renderer is a bug waiting to happen in December. The caller resolves `appliedOn`
 * and `approvedOn` to the office's own calendar day before handing them over, so this
 * function is pure and prints the same page for the same input anywhere it runs.
 */
export interface LeaveNocDetails {
  /** The organisation as it calls itself, which is also the wordmark at the top. */
  organizationName: string;
  employeeName: string;
  /**
   * The company's own identifier for this person, which is the one a reader recognises.
   *
   * Null where nobody has assigned one, and the certificate then simply does not claim one:
   * printing the generated internal code instead would put a number on an external document
   * that means nothing to the person reading it and does not match their file.
   */
  employeeId: string | null;
  leaveTypeName: string;
  /** `YYYY-MM-DD`, both ends inclusive. */
  startDate: string;
  endDate: string;
  requestedDays: number;
  /** `YYYY-MM-DD` in the office's timezone, or null if it was never recorded. */
  appliedOn: string | null;
  approvedOn: string | null;
  /** True where the notice policy granted it on the spot and no person decided it. */
  autoApproved: boolean;
  /** Who decided it, where a person did. */
  approvedBy: string | null;
  /** Null for a leave type that asks for no handover -- sickness nobody saw coming. */
  handedOver: boolean | null;
  reference: string;
  /** Today, in the office's timezone. */
  issuedOn: string;
}

const A4 = { width: 595.28, height: 841.89 } as const;
const MARGIN = 56;
const CONTENT = A4.width - MARGIN * 2;

const BRAND = '#0066FF';
const INK = '#091426';
const MUTED = '#45474C';
const FAINT = '#9AA0A6';
const RULE = '#E3E5E8';

/**
 * The Blinto mark, as the one path the exported SVG is.
 *
 * Drawn as vector rather than shipped as a PNG beside the build: PDFKit takes SVG path data
 * directly, so the mark stays sharp at any print size and there is no binary asset for the
 * Nest build to remember to copy. Its own box is 22.2927 x 20.7728, which is what the scale
 * below divides into.
 */
const LOGO_PATH =
  'M18.568 9.23788C19.8219 8.28913 20.6084 6.78797 20.6084 5.13077C20.6053 2.30323 18.3234 0 15.5151 0C13.6884 0 12.0474 0.979965 11.1464 2.49985C10.2454 0.979965 8.60438 0 6.77762 0C3.96935 0 1.68745 2.30323 1.68745 5.13389C1.68745 6.78797 2.47389 8.29225 3.72785 9.24101C1.50168 10.1367 1.5676e-05 12.3182 1.5676e-05 14.79C1.5676e-05 18.0888 2.66276 20.7728 5.93545 20.7728C8.14614 20.7728 10.1246 19.5431 11.1464 17.6581C12.1681 19.5462 14.1466 20.7728 16.3573 20.7728C19.63 20.7696 22.2927 18.0888 22.2927 14.79C22.2927 12.3182 20.7911 10.1367 18.568 9.23788ZM11.9854 4.21322C12.4003 2.59035 13.8525 1.45746 15.5151 1.45746C17.5246 1.45746 19.1594 3.1053 19.1594 5.13077C19.1594 6.8067 18.0354 8.2704 16.4254 8.68861C16.1313 8.76663 15.8216 8.80408 15.512 8.80408H11.8709V5.13389C11.8709 4.8218 11.908 4.50971 11.9854 4.21322ZM3.13338 5.13389C3.13338 3.10842 4.76818 1.46058 6.77762 1.46058C8.44028 1.46058 9.8924 2.59347 10.3073 4.21635C10.3847 4.51283 10.4219 4.82492 10.4219 5.13701V8.81032H6.77762C6.468 8.81032 6.16147 8.77287 5.86733 8.69485C4.2573 8.27352 3.13338 6.80982 3.13338 5.13389ZM10.2825 15.9197C9.77165 17.9171 7.98514 19.3122 5.93545 19.3122C3.46158 19.3122 1.44904 17.2836 1.44904 14.79C1.44904 12.7239 2.83305 10.9232 4.81462 10.4082C5.17688 10.3146 5.55461 10.2678 5.93854 10.2678H6.78071H10.4249V14.79C10.4219 15.1739 10.3754 15.5546 10.2825 15.9197ZM16.3573 19.3122C14.3076 19.3122 12.5211 17.9171 12.0102 15.9197C11.9173 15.5546 11.8709 15.1739 11.8709 14.7869V10.2647H15.5151H16.3573C16.7381 10.2647 17.1159 10.3115 17.4781 10.4051C19.4597 10.9201 20.8437 12.7208 20.8437 14.7869C20.8437 17.2836 18.8312 19.3122 16.3573 19.3122Z';

const LOGO_BOX = { width: 22.2927, height: 20.7728 } as const;

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

/**
 * `2026-09-25` as `25 September 2026`.
 *
 * Spelled out rather than numeric, because a certificate is read by people outside this
 * company -- an embassy, a landlord, another employer -- and `09/10/2026` is two different
 * days depending on which side of the Atlantic reads it. Formatted from the parts rather
 * than through `Date`, so no timezone can move it and no ICU build can change its wording.
 */
export function formatCertificateDate(date: string): string {
  const [year, month, day] = date.split('-');
  const name = MONTHS[Number(month) - 1];

  if (!year || !name || !day) {
    return date;
  }

  return `${String(Number(day))} ${name} ${year}`;
}

/** `2 days`, or `1 day`, or `0.5 days` -- the trailing zeros of a decimal column removed. */
export function formatDayCount(days: number): string {
  const rounded = Math.round(days * 100) / 100;

  return `${String(rounded)} ${rounded === 1 ? 'day' : 'days'}`;
}

/**
 * Who granted it, in the words the certificate should use.
 *
 * The two cases are genuinely different and the letter should not blur them: a person
 * weighed this request, or the notice policy let it through without anybody reading it.
 * Naming the policy as "System" is the honest answer to the second -- an approval nobody
 * made should not arrive under somebody's name.
 */
export function describeApprover(autoApproved: boolean, approvedBy: string | null): string {
  if (autoApproved) {
    return 'System (approved automatically by the leave policy)';
  }

  return approvedBy ?? 'Not recorded';
}

/** Whether the work was handed over, including the case where nobody was asked. */
export function describeHandover(handedOver: boolean | null): string {
  if (handedOver === null) {
    return 'Not required';
  }

  return handedOver ? 'Yes' : 'No';
}

/**
 * A draft No Objection Certificate for one approved leave request.
 *
 * Draft in the strongest sense the page can manage: a watermark across it, a banner under
 * the title, and the seal and signature drawn as empty placeholders. None of that is
 * decoration -- a certificate that looks finished but carries no seal is exactly the thing
 * somebody hands to a consulate by mistake, and it has to be impossible to do that by
 * accident.
 *
 * Returns the whole file as a buffer rather than streaming to the response: it is one page
 * of a few kilobytes, and building it in hand means the caller can set `Content-Length`,
 * hash it, or write a test against the bytes.
 */
export function renderLeaveNoc(details: LeaveNocDetails): Promise<Buffer> {
  const doc = new PDFDocument({
    size: 'A4',
    margin: MARGIN,
    info: {
      Title: `No Objection Certificate (draft) - ${details.employeeName}`,
      Author: details.organizationName,
      Subject: `Leave from ${details.startDate} to ${details.endDate}`,
    },
  });

  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  watermark(doc);
  const afterHeader = header(doc, details);
  const afterTitle = title(doc, afterHeader);
  const afterBody = salutation(doc, details, afterTitle);
  const afterTable = table(doc, details, afterBody);

  closing(doc, details, afterTable);
  footer(doc, details);

  doc.end();

  return done;
}

/** The diagonal DRAFT, laid down first so every later mark sits over it. */
function watermark(doc: PDFKit.PDFDocument): void {
  doc
    .save()
    .rotate(-45, { origin: [A4.width / 2, A4.height / 2] })
    .fillColor('#0066FF')
    .fillOpacity(0.07)
    .fontSize(110)
    .font('Helvetica-Bold')
    .text('DRAFT', 0, A4.height / 2 - 70, { width: A4.width, align: 'center' })
    .restore();
}

/** The mark, the name, and the rule under them. */
function header(doc: PDFKit.PDFDocument, details: LeaveNocDetails): number {
  const size = 30;
  const scale = size / LOGO_BOX.height;

  doc.save().translate(MARGIN, MARGIN).scale(scale).path(LOGO_PATH).fill(BRAND).restore();

  doc
    .font('Helvetica-Bold')
    .fontSize(22)
    .fillColor(BRAND)
    .text(details.organizationName, MARGIN + LOGO_BOX.width * scale + 10, MARGIN + 4);

  const ruleY = MARGIN + size + 16;

  doc
    .moveTo(MARGIN, ruleY)
    .lineTo(MARGIN + CONTENT, ruleY)
    .lineWidth(1)
    .strokeColor(RULE)
    .stroke();

  // Reference and date of issue, the two things a filing clerk looks for first.
  doc
    .font('Helvetica')
    .fontSize(9)
    .fillColor(MUTED)
    .text(`Reference: ${details.reference}`, MARGIN, ruleY + 14, {
      width: CONTENT,
      align: 'right',
    })
    .text(`Date of issue: ${formatCertificateDate(details.issuedOn)}`, MARGIN, ruleY + 27, {
      width: CONTENT,
      align: 'right',
    });

  return ruleY + 56;
}

function title(doc: PDFKit.PDFDocument, y: number): number {
  doc
    .font('Helvetica-Bold')
    .fontSize(16)
    .fillColor(INK)
    .text('NO OBJECTION CERTIFICATE', MARGIN, y, {
      width: CONTENT,
      align: 'center',
      characterSpacing: 1.2,
    });

  // The banner. Said in words as well as in the watermark, because a watermark photocopies
  // away and a sentence does not.
  const bannerY = y + 28;

  doc
    .roundedRect(MARGIN, bannerY, CONTENT, 26, 6)
    .fillColor('#FFF6CE')
    .fill()
    .font('Helvetica-Bold')
    .fontSize(9)
    .fillColor('#7A5B00')
    .text(
      'DRAFT — not valid until the company seal and the authorised signature are applied.',
      MARGIN,
      bannerY + 9,
      { width: CONTENT, align: 'center' },
    );

  return bannerY + 48;
}

function salutation(doc: PDFKit.PDFDocument, details: LeaveNocDetails, y: number): number {
  doc
    .font('Helvetica-Bold')
    .fontSize(10.5)
    .fillColor(INK)
    .text('TO WHOM IT MAY CONCERN', MARGIN, y, { characterSpacing: 0.6 });

  const named = details.employeeId
    ? `${details.employeeName} (Employee ID ${details.employeeId})`
    : details.employeeName;
  const text =
    `This is to certify that ${named} is an employee of ${details.organizationName}. ` +
    `Leave has been approved for the period stated below, and the company has no objection ` +
    `to it being taken.`;

  doc
    .font('Helvetica')
    .fontSize(11)
    .fillColor(MUTED)
    .text(text, MARGIN, y + 24, { width: CONTENT, align: 'justify', lineGap: 3 });

  return y + 24 + doc.heightOfString(text, { width: CONTENT, lineGap: 3 }) + 22;
}

/** The request itself, one fact per row. */
function table(doc: PDFKit.PDFDocument, details: LeaveNocDetails, y: number): number {
  const rows: [string, string][] = [
    ['Employee name', details.employeeName],
    ['Employee ID', details.employeeId ?? '—'],
    ['Leave type', details.leaveTypeName],
    [
      'Leave dates',
      details.startDate === details.endDate
        ? formatCertificateDate(details.startDate)
        : `${formatCertificateDate(details.startDate)} to ${formatCertificateDate(details.endDate)}`,
    ],
    ['Number of days', formatDayCount(details.requestedDays)],
    ['Date of request', details.appliedOn ? formatCertificateDate(details.appliedOn) : '—'],
    ['Date of approval', details.approvedOn ? formatCertificateDate(details.approvedOn) : '—'],
    ['Approved by', describeApprover(details.autoApproved, details.approvedBy)],
    ['Handover completed', describeHandover(details.handedOver)],
  ];

  const labelWidth = 150;
  const rowHeight = 24;
  const height = rows.length * rowHeight;

  doc.roundedRect(MARGIN, y, CONTENT, height, 8).lineWidth(1).strokeColor(RULE).stroke();

  rows.forEach(([label, value], index) => {
    const rowY = y + index * rowHeight;

    if (index > 0) {
      doc
        .moveTo(MARGIN, rowY)
        .lineTo(MARGIN + CONTENT, rowY)
        .lineWidth(0.5)
        .strokeColor(RULE)
        .stroke();
    }

    doc
      .font('Helvetica')
      .fontSize(10)
      .fillColor(MUTED)
      .text(label, MARGIN + 14, rowY + 7, { width: labelWidth - 14 });

    doc
      .font('Helvetica-Bold')
      .fontSize(10)
      .fillColor(INK)
      .text(value, MARGIN + labelWidth, rowY + 7, { width: CONTENT - labelWidth - 14 });
  });

  return y + height + 26;
}

function closing(doc: PDFKit.PDFDocument, details: LeaveNocDetails, y: number): void {
  const text =
    `This certificate has been issued at the request of ${details.employeeName} and records ` +
    `the leave approved above. It confirms nothing beyond that.`;

  doc
    .font('Helvetica')
    .fontSize(11)
    .fillColor(MUTED)
    .text(text, MARGIN, y, { width: CONTENT, align: 'justify', lineGap: 3 });
}

/**
 * The two things a draft is missing, drawn as the spaces they will occupy.
 *
 * Empty boxes rather than nothing at all: they say what is absent and how much room it
 * needs, so the issued version is the same page with two marks added rather than a
 * different layout.
 */
function footer(doc: PDFKit.PDFDocument, details: LeaveNocDetails): void {
  const boxHeight = 88;
  const boxWidth = 190;
  const y = A4.height - MARGIN - boxHeight - 46;

  const placeholder = (x: number, caption: string, note: string): void => {
    doc
      .save()
      .roundedRect(x, y, boxWidth, boxHeight, 8)
      .lineWidth(1)
      .dash(4, { space: 3 })
      .strokeColor('#C9CDD2')
      .stroke()
      .restore();

    doc
      .font('Helvetica')
      .fontSize(9)
      .fillColor(FAINT)
      .text(note, x, y + boxHeight / 2 - 6, { width: boxWidth, align: 'center' });

    doc
      .font('Helvetica-Bold')
      .fontSize(9.5)
      .fillColor(MUTED)
      .text(caption, x, y + boxHeight + 10, { width: boxWidth, align: 'center' });
  };

  placeholder(MARGIN, 'Company seal', 'to be affixed');
  placeholder(MARGIN + CONTENT - boxWidth, 'Chief Executive Officer', 'signature to be applied');

  doc
    .font('Helvetica')
    .fontSize(8)
    .fillColor(FAINT)
    .text(
      `${details.organizationName} · ${details.reference} · generated from the leave record on ` +
        `${formatCertificateDate(details.issuedOn)}`,
      MARGIN,
      A4.height - MARGIN - 10,
      { width: CONTENT, align: 'center' },
    );
}
