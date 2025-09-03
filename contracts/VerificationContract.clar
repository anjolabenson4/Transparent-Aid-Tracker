;; VerificationContract.clar
;; Core contract for Transparent Aid Tracker
;; Provides comprehensive verification and auditing of supply chain from donation to distribution
;; Aggregates data from other contracts via traits (assumed defined in separate files)
;; Uses latest Clarity syntax with traits, constants, and advanced error handling

;; Define traits first
(use-trait supply-item-trait 
  .supply-item-trait.supply-item-trait)

(use-trait donation-trait 
  .donation-trait.donation-trait)

(use-trait logistics-trait 
  .logistics-trait.logistics-trait)

(use-trait distribution-trait 
  .distribution-trait.distribution-trait)

(use-trait audit-trait 
  .audit-trait.audit-trait)

;; Constants
(define-constant ERR-UNAUTHORIZED u100)
(define-constant ERR-INVALID-ITEM u101)
(define-constant ERR-INVALID-DONATION u102)
(define-constant ERR-NO-TRAIL u103)
(define-constant ERR-PAUSED u104)
(define-constant ERR-INVALID-TIMESTAMP u105)
(define-constant ERR-INVALID-HASH u106)
(define-constant ERR-EXPIRED-TRAIL u107)
(define-constant ERR-INVALID-RECIPIENT u108)
(define-constant ERR-DIVERSION-DETECTED u109)
(define-constant ERR-INVALID-PARAM u110)
(define-constant MAX-AUDIT-TRAIL-LENGTH u50)
(define-constant AUDIT-EXPIRY-BLOCKS u1440)

;; Data Variables
(define-data-var contract-paused bool false)
(define-data-var admin principal tx-sender)
(define-data-var audit-counter uint u0)

;; Data Maps 
(define-map audit-trails
  { audit-id: uint }
  {
    item-id: (buff 32),
    donation-id: (optional uint),
    trail-steps: (list MAX-AUDIT-TRAIL-LENGTH 
      {
        actor: principal,
        action: (string-ascii 32),
        timestamp: uint,
        location-hash: (buff 32),
        metadata: (string-utf8 256)
      }),
    verified: bool,
    diversion-flags: (list 10 (string-ascii 64)),
    expiry: uint
  })

(define-map item-verifications
  { item-id: (buff 32) }
  {
    status: (string-ascii 32),
    last-verified: uint,
    verifier: principal,
    integrity-hash: (buff 32)
  })

(define-map donation-verifications
  { donation-id: uint }
  {
    total-items: uint,
    verified-items: uint,
    donor: principal,
    recipient-camp: (string-ascii 64),
    status: (string-ascii 32)
  })

(define-map access-logs
  { log-id: uint }
  {
    accessor: principal,
    queried-id: (buff 32),
    timestamp: uint,
    purpose: (string-utf8 128)
  })

;; Private Functions
(define-private (is-admin (caller principal))
  (is-eq caller (var-get admin)))

(define-private (compute-integrity-hash (trail 
  (list MAX-AUDIT-TRAIL-LENGTH 
    {
      actor: principal,
      action: (string-ascii 32),
      timestamp: uint,
      location-hash: (buff 32),
      metadata: (string-utf8 256)
    })))
  (fold hash-step trail (buff 32)))

(define-private (hash-step (step 
  {
    actor: principal,
    action: (string-ascii 32),
    timestamp: uint,
    location-hash: (buff 32),
    metadata: (string-utf8 256)
  }) (acc (buff 32)))
  (sha256 (concat (concat (concat (concat (principal-to-buff (get actor step)) (get action step)) (int-to-buff (get timestamp step))) (get location-hash step)) (string-to-buff (get metadata step)))))

(define-private (check-diversion (trail 
  (list MAX-AUDIT-TRAIL-LENGTH 
    {
      actor: principal,
      action: (string-ascii 32),
      timestamp: uint,
      location-hash: (buff 32),
      metadata: (string-utf8 256)
    })))
  (let ((flags (list)))
    ;; Example checks: timestamp monotonicity, actor authorizations, etc.
    (fold check-step trail {prev-ts: u0, flags: flags})))

(define-private (check-step (step 
  {
    actor: principal,
    action: (string-ascii 32),
    timestamp: uint,
    location-hash: (buff 32),
    metadata: (string-utf8 256)
  }) (acc {prev-ts: uint, flags: (list 10 (string-ascii 64))}))
  (let ((new-flags (if (> (get prev-ts acc) (get timestamp step))
                       (append (get flags acc) "timestamp-reversal")
                       (get flags acc))))
    {prev-ts: (get timestamp step), flags: new-flags}))

;; Public Functions
(define-public (pause-contract)
  (begin
    (asserts! (is-admin tx-sender) (err ERR-UNAUTHORIZED))
    (var-set contract-paused true)
    (ok true)))

(define-public (unpause-contract)
  (begin
    (asserts! (is-admin tx-sender) (err ERR-UNAUTHORIZED))
    (var-set contract-paused false)
    (ok true)))

(define-public (set-admin (new-admin principal))
  (begin
    (asserts! (is-admin tx-sender) (err ERR-UNAUTHORIZED))
    (var-set admin new-admin)
    (ok true)))

(define-public (verify-item-chain (item-id (buff 32)) (supply-trait <supply-item-trait>) (logistics-trait <logistics-trait>) (distribution-trait <distribution-trait>) (audit-trait <audit-trait>))
  (let ((item-details (unwrap! (contract-call? supply-trait get-item-details item-id) (err ERR-INVALID-ITEM)))
        (logs (unwrap! (contract-call? logistics-trait get-logistics-logs item-id) (err ERR-NO-TRAIL)))
        (distribution (unwrap! (contract-call? distribution-trait get-distribution-record item-id) (err ERR-INVALID-RECIPIENT)))
        (trail (map logistics-to-trail logs)) ;; Convert logs to standard trail format
        (check-result (check-diversion trail))
        (integrity-hash (compute-integrity-hash trail))
        (audit-id (var-get audit-counter))
        (flags (get flags check-result)))
    (asserts! (not (var-get contract-paused)) (err ERR-PAUSED))
    (asserts! (> (len trail) u0) (err ERR-NO-TRAIL))
    (try! (contract-call? audit-trait log-event item-id tx-sender "verify-item" (sha256 item-id) "Item chain verification"))
    (map-set audit-trails {audit-id: audit-id}
      {
        item-id: item-id,
        donation-id: none,
        trail-steps: trail,
        verified: (is-eq (len flags) u0),
        diversion-flags: flags,
        expiry: (+ block-height AUDIT-EXPIRY-BLOCKS)
      })
    (map-set item-verifications {item-id: item-id}
      {
        status: (if (is-eq (len flags) u0) "verified" "flagged"),
        last-verified: block-height,
        verifier: tx-sender,
        integrity-hash: integrity-hash
      })
    (var-set audit-counter (+ audit-id u1))
    (if (is-eq (len flags) u0)
      (ok true)
      (err ERR-DIVERSION-DETECTED))))

(define-private (logistics-to-trail (log 
  {
    from: principal,
    to: principal,
    timestamp: uint,
    status: (string-ascii 32)
  }))
  {
    actor: (get from log),
    action: (get status log),
    timestamp: (get timestamp log),
    location-hash: (sha256 (principal-to-buff (get to log))),
    metadata: ""
  })

(define-public (verify-donation (donation-id uint) (donation-trait <donation-trait>) (supply-trait <supply-item-trait>))
  (let ((donation-details (unwrap! (contract-call? donation-trait get-donation-details donation-id) (err ERR-INVALID-DONATION)))
        (items (get items donation-details))
        (verified-count (fold count-verified items u0)))
    (asserts! (not (var-get contract-paused)) (err ERR-PAUSED))
    (map-set donation-verifications {donation-id: donation-id}
      {
        total-items: (len items),
        verified-items: verified-count,
        donor: (get donor donation-details),
        recipient-camp: "default-camp", ;; Placeholder
        status: (if (is-eq verified-count (len items)) "fully-verified" "partial")
      })
    (ok (> verified-count u0))))

(define-private (count-verified (item-id (buff 32)) (acc uint))
  (match (map-get? item-verifications {item-id: item-id})
    verification (if (is-eq (get status verification) "verified") (+ acc u1) acc)
    acc))

(define-public (get-audit-trail (audit-id uint))
  (match (map-get? audit-trails {audit-id: audit-id})
    trail (if (< block-height (get expiry trail))
            (ok trail)
            (err ERR-EXPIRED-TRAIL))
    (err ERR-NO-TRAIL)))

(define-public (log-access (queried-id (buff 32)) (purpose (string-utf8 128)))
  (let ((log-id (var-get audit-counter)))
    (map-set access-logs {log-id: log-id}
      {
        accessor: tx-sender,
        queried-id: queried-id,
        timestamp: block-height,
        purpose: purpose
      })
    (var-set audit-counter (+ log-id u1))
    (ok true)))

(define-read-only (get-item-verification (item-id (buff 32)))
  (map-get? item-verifications {item-id: item-id}))

(define-read-only (get-donation-verification (donation-id uint))
  (map-get? donation-verifications {donation-id: donation-id}))

(define-read-only (is-contract-paused)
  (var-get contract-paused))

(define-read-only (get-admin)
  (var-get admin))

(define-read-only (get-audit-count)
  (var-get audit-counter))

;; Additional robust features: Batch verification
(define-public (batch-verify-items (item-ids (list 10 (buff 32))) (supply-trait <supply-item-trait>) (logistics-trait <logistics-trait>) (distribution-trait <distribution-trait>) (audit-trait <audit-trait>))
  (fold batch-verify-step item-ids (ok u0)))

(define-private (batch-verify-step (item-id (buff 32)) (acc (response uint uint)))
  (match acc
    count (match (verify-item-chain item-id supply-trait logistics-trait distribution-trait audit-trait)
            success (+ count u1)
            error count)
    error acc))

;; Integrity check function
(define-public (check-integrity (item-id (buff 32)) (expected-hash (buff 32)))
  (match (map-get? item-verifications {item-id: item-id})
    verification (if (is-eq (get integrity-hash verification) expected-hash)
                   (ok true)
                   (err ERR-INVALID-HASH))
    (err ERR-INVALID-ITEM)))

;; Emergency purge expired audits (admin only)
(define-public (purge-expired-audits (audit-ids (list 20 uint)))
  (begin
    (asserts! (is-admin tx-sender) (err ERR-UNAUTHORIZED))
    (fold purge-step audit-ids (ok u0))))

(define-private (purge-step (audit-id uint) (acc (response uint uint)))
  (match acc
    count (match (map-get? audit-trails {audit-id: audit-id})
            trail (if (> block-height (get expiry trail))
                    (begin
                      (map-delete audit-trails {audit-id: audit-id})
                      (ok (+ count u1)))
                    acc)
            acc)
    error acc))

(define-public (update-item-verification 
    (item-id (buff 32)) 
    (new-status (string-ascii 32)))
  (begin
    (asserts! (not (var-get contract-paused)) (err ERR-PAUSED))
    (asserts! (is-admin tx-sender) (err ERR-UNAUTHORIZED))
    (map-set item-verifications
      { item-id: item-id }
      {
        status: new-status,
        last-verified: block-height,
        verifier: tx-sender,
        integrity-hash: (sha256 item-id)
      })
    (ok true)))

(define-public (update-donation-verification
    (donation-id uint)
    (new-status (string-ascii 32)))
  (begin
    (asserts! (not (var-get contract-paused)) (err ERR-PAUSED)) 
    (asserts! (is-admin tx-sender) (err ERR-UNAUTHORIZED))
    (map-set donation-verifications
      { donation-id: donation-id }
      {
        total-items: u0,
        verified-items: u0,
        donor: tx-sender,
        recipient-camp: "default",
        status: new-status
      })
    (ok true)))

(begin
  (var-set admin tx-sender)
  (var-set contract-paused false)
  (var-set audit-counter u0))