import PDFDocument from 'pdfkit';
import type Database from 'better-sqlite3';
import { verifyAuditChain } from './auditService.js';
import { maskAccountNo, maskAddress, maskPhone } from './cryptoService.js';
import { computeOverdueAmount } from './scoringService.js';
import type { CaseRow, RiskReason } from '../types/index.js';

export function generateCaseDossierPdf(db: Database.Database, caseId: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const row = db
      .prepare(
        `SELECT c.*, u.name as agent_name
         FROM cases c
         LEFT JOIN users u ON u.id = c.assigned_agent_id
         WHERE c.id = ?`
      )
      .get(caseId) as (CaseRow & { agent_name?: string | null }) | undefined;

    if (!row) {
      reject(new Error('Case not found'));
      return;
    }

    const timeline = db
      .prepare(
        `SELECT ce.*, u.name as actor_name
         FROM case_events ce
         LEFT JOIN users u ON u.id = ce.actor_id
         WHERE ce.case_id = ?
         ORDER BY ce.created_at ASC`
      )
      .all(caseId) as Array<{ event_type: string; summary: string; actor_name: string | null; created_at: string }>;

    const compliance = db
      .prepare(
        `SELECT action_type, decision, rule_code, reason, created_at
         FROM compliance_logs WHERE case_id = ? ORDER BY created_at ASC`
      )
      .all(caseId) as Array<{ action_type: string; decision: string; rule_code: string; reason: string; created_at: string }>;

    const payments = db
      .prepare(
        `SELECT amount, channel, gateway_order_id, status, receipt_no, utr, created_at
         FROM payment_attempts WHERE case_id = ? ORDER BY created_at ASC`
      )
      .all(caseId) as Array<{
      amount: number;
      channel: string;
      gateway_order_id: string;
      status: string;
      receipt_no: string | null;
      utr: string | null;
      created_at: string;
    }>;

    const notes = db
      .prepare(
        `SELECT verbatim_text, language, reason_category, sentiment, hardship_flag, created_at
         FROM borrower_notes WHERE case_id = ? ORDER BY created_at ASC`
      )
      .all(caseId) as Array<{
      verbatim_text: string;
      language: string;
      reason_category: string;
      sentiment: number;
      hardship_flag: number;
      created_at: string;
    }>;

    const auditEntries = db
      .prepare(
        `SELECT seq_no, action, actor_id, actor_role, entry_hash, created_at
         FROM audit_logs
         WHERE entity_id = ? OR after_json LIKE ?
         ORDER BY seq_no ASC`
      )
      .all(caseId, `%${caseId}%`) as Array<{
      seq_no: number;
      action: string;
      actor_id: string;
      actor_role: string;
      entry_hash: string;
      created_at: string;
    }>;

    const verify = verifyAuditChain(db);
    const latestAudit = db
      .prepare('SELECT seq_no, entry_hash FROM audit_logs ORDER BY seq_no DESC LIMIT 1')
      .get() as { seq_no: number; entry_hash: string } | undefined;

    const overdueNow =
      row.status === 'PAID'
        ? 0
        : row.overdue_amount > 0
          ? row.overdue_amount
          : computeOverdueAmount(row.emi_amount, row.missed_emi_count, row.outstanding_amount);
    const reasons = JSON.parse(row.risk_reasons_json || '[]') as RiskReason[];

    const doc = new PDFDocument({ margin: 45, size: 'A4' });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const h1 = (title: string) => {
      doc.moveDown(0.7);
      doc.fontSize(12).fillColor('#0F2942').font('Helvetica-Bold').text(title);
      doc.moveTo(45, doc.y + 2).lineTo(550, doc.y + 2).strokeColor('#CBD5E1').stroke();
      doc.moveDown(0.4);
      doc.font('Helvetica').fontSize(9.5).fillColor('#1E293B');
    };

    // Header
    doc.fontSize(16).fillColor('#0F2942').font('Helvetica-Bold').text('RecoverIQ — Regulator-Ready Case Dossier');
    doc
      .fontSize(9)
      .fillColor('#475569')
      .font('Helvetica')
      .text(
        `One case. One trail. Full visibility. | Generated: ${new Date().toISOString()} | Synthetic Demo Data (PII Masked)`
      );

    // 1. Masked Borrower & Loan Summary
    h1('1. Masked Borrower & Account Summary');
    doc.text(`Case ID: ${row.id}   |   Status: ${row.status}   |   Channel: ${row.channel}`);
    doc.text(`Borrower: ${row.anonymized_at ? 'ANONYMIZED BORROWER' : row.borrower_name}   |   Account: ${maskAccountNo(row.account_last4)}`);
    doc.text(`Phone: ${maskPhone(row.phone_last4)}   |   Location: ${maskAddress(row.city, row.state, row.pincode)}`);
    doc.text(`Loan Type: ${row.loan_type}   |   EMI: INR ${row.emi_amount.toLocaleString('en-IN')}   |   DPD: ${row.dpd} days (${row.dpd_bucket})`);
    doc.text(`Overdue Now: INR ${overdueNow.toLocaleString('en-IN')}   |   Total Outstanding: INR ${row.outstanding_amount.toLocaleString('en-IN')}`);
    doc.text(`Assigned Agent: ${row.agent_name || row.assigned_agent_id || 'Unassigned'}   |   Hardship Flag: ${row.hardship_flag ? 'YES (Care Queue)' : 'NO'}`);
    if (row.dispute_reason) {
      doc.text(`Dispute Hold Reason: ${row.dispute_reason} (SLA Due: ${row.dispute_sla_due_at || 'N/A'})`);
    }

    // 2. Risk & Priority Scoring Reasons
    h1('2. Explainable Risk & Priority Scoring');
    doc.text(`Risk Score: ${row.risk_score}/100   |   Priority Rank Score: ${row.priority_score}/100   |   Statistical Prior: ${Math.round((row.statistical_prob || 0.5) * 100)}%`);
    for (const r of reasons) {
      doc.text(`• [${r.code}] ${r.label}`);
    }

    // 3. Compliance Decisions
    h1(`3. Compliance Policy Decisions (${compliance.length} checks)`);
    if (compliance.length === 0) {
      doc.text('No outbound compliance checks recorded for this case yet.');
    } else {
      for (const cl of compliance.slice(0, 25)) {
        doc.text(`• ${cl.created_at.slice(0, 19)} | ${cl.action_type} -> ${cl.decision} (${cl.rule_code}): ${cl.reason}`);
      }
    }

    // 4. Payments & Gateway IDs
    h1(`4. Payment Attempts & Signed Gateway Confirmations (${payments.length})`);
    if (payments.length === 0) {
      doc.text('No payment attempts recorded.');
    } else {
      for (const p of payments) {
        doc.text(
          `• ${p.created_at.slice(0, 19)} | INR ${p.amount.toLocaleString('en-IN')} (${p.channel}) | Order: ${p.gateway_order_id} | Status: ${p.status}${p.receipt_no ? ` | Receipt: ${p.receipt_no}` : ''}${p.utr ? ` | UTR: ${p.utr}` : ''}`
        );
      }
    }

    // 5. Verbatim Borrower Statements
    h1(`5. Verbatim Borrower Statements (${notes.length})`);
    if (notes.length === 0) {
      doc.text('No verbatim borrower statements recorded.');
    } else {
      for (const n of notes) {
        doc.text(
          `• [${n.created_at.slice(0, 19)} | ${n.language.toUpperCase()} | ${n.reason_category} | sentiment ${n.sentiment}${n.hardship_flag ? ' | HARDSHIP' : ''}]`
        );
        doc.text(`  "${n.verbatim_text}"`);
      }
    }

    // 6. Full Case Timeline
    h1(`6. Case Operational Timeline (${timeline.length} events)`);
    if (timeline.length === 0) {
      doc.text('No operational events recorded.');
    } else {
      for (const ev of timeline.slice(0, 30)) {
        doc.text(`• ${ev.created_at.slice(0, 19)} | ${ev.event_type} | ${ev.actor_name || 'System'} — ${ev.summary}`);
      }
    }

    // 7. Audit Chain Verification & Hash
    h1('7. Tamper-Evident Audit Chain Verification');
    doc.text(
      `Global Chain Integrity: ${verify.valid ? 'VERIFIED INTACT' : `TAMPER DETECTED AT #${verify.firstTamperedSeq}`} (${verify.totalChecked} entries checked in ${verify.durationMs} ms)`
    );
    if (latestAudit) {
      doc.text(`Latest Chain Head (#${latestAudit.seq_no}): ${latestAudit.entry_hash}`);
    }
    doc.text(`Case-Scoped Audit Entries (${auditEntries.length}):`);
    for (const a of auditEntries.slice(0, 20)) {
      doc.text(`• Seq #${a.seq_no} | ${a.created_at.slice(0, 19)} | ${a.action} | ${a.actor_id} (${a.actor_role}) | Hash ${a.entry_hash.slice(0, 20)}...`);
    }

    doc.moveDown(1);
    doc.fontSize(8).fillColor('#64748B').text('RecoverIQ — Synthetic data / simulated gateway and messaging. Generated for audit & regulatory review.');
    doc.end();
  });
}
