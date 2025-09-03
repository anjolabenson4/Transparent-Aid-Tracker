# 🌍 Transparent Aid Tracker

Welcome to Transparent Aid Tracker, a blockchain-based platform built on the Stacks network using Clarity smart contracts! This project addresses the critical real-world problem of supply diversion in refugee camps by providing an immutable, transparent supply chain for tracking aid from donors to final recipients. By leveraging blockchain, we ensure verifiable deliveries, reduce corruption, and build trust among donors, NGOs, logistics providers, and refugees.

## ✨ Features

📦 Register and track supply items with unique identifiers  
💰 Secure donor contributions and fund allocations  
🚚 Real-time logistics tracking from origin to camp  
🏕️ Inventory management at refugee camps  
👥 Verifiable distribution to individual recipients  
🔍 Audit trails and verification tools to detect diversion  
🚫 Anti-fraud mechanisms like multi-signature approvals  
📊 Reporting dashboards for stakeholders (via off-chain integration)  
🔒 Privacy-preserving recipient data using hashes  

## 🛠 How It Works

**For Donors**  
- Register as a donor and contribute funds or items via the DonationContract.  
- Specify the type, quantity, and destination of supplies.  
- Receive a unique donation ID to track progress.  

**For Logistics Providers**  
- Use the LogisticsTracker to log shipments, including timestamps and geo-hashes.  
- Require multi-sig confirmations at each handover point to prevent unauthorized changes.  

**For Camp Administrators**  
- Manage incoming supplies with CampInventory, scanning items upon arrival.  
- Distribute items to recipients via the DistributionContract, recording proofs of receipt.  

**For Verifiers/Auditors**  
- Query the VerificationContract for end-to-end traces of any supply item.  
- Use the AuditTrailContract to generate reports on discrepancies or potential diversions.  

**For Recipients**  
- Verify receipt of aid through hashed personal identifiers, ensuring privacy while proving delivery.  

All transactions are immutable on the Stacks blockchain, secured by Bitcoin, making it nearly impossible to alter records post-facto.

## 📜 Smart Contracts Overview

This project utilizes 8 interconnected Clarity smart contracts for modularity, security, and scalability:  

1. **DonorRegistry.clar**: Registers donors and manages their profiles, including verification status.  
2. **SupplyItem.clar**: Defines and registers unique supply items (e.g., food, medicine) with metadata like batch numbers and expiration dates.  
3. **DonationContract.clar**: Handles donation submissions, including token transfers (using STX or SIP-10 fungible tokens) and linking to supply items.  
4. **LogisticsTracker.clar**: Tracks supply movements with timestamped logs, requiring signatures from senders and receivers.  
5. **CampInventory.clar**: Manages stock levels at camps, including check-ins, stock deductions, and low-stock alerts.  
6. **DistributionContract.clar**: Records distributions to recipients, using hashed IDs for privacy and requiring proof-of-receipt.  
7. **VerificationContract.clar**: Provides read-only functions to verify the full chain of custody for any item or donation.  
8. **AuditTrailContract.clar**: Logs all events across contracts and enables querying for anomalies, with governance for dispute resolution.  

These contracts interact via traits and public functions, ensuring data flows securely (e.g., DonationContract calls SupplyItem to mint item tokens).

## 🚀 Getting Started

1. Install the Clarinet SDK for Clarity development.  
2. Clone the repo and deploy contracts to a Stacks testnet.  
3. Integrate with a frontend (e.g., React) for user interactions.  
4. Test end-to-end flows: Donate → Ship → Receive → Verify.  

Join the fight against aid diversion—transparency saves lives! 🌟