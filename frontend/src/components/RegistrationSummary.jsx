/**
 * RegistrationSummary — displays collected registration data
 * and provides Confirm/Edit actions.
 */

function RegistrationSummary({ data, onConfirm, onEdit, isSubmitting }) {
  const fields = [
    { label: 'Full Name', value: data.full_name },
    { label: 'Age', value: data.age },
    { label: 'Gender', value: data.gender },
    { label: 'Mobile Number', value: data.mobile_number },
    { label: 'Address', value: data.address },
    { label: 'Health Service', value: data.health_service },
  ]

  return (
    <div className="registration-summary">
      <div className="summary-header">
        <span>📋</span>
        <h3>Registration Summary</h3>
      </div>

      <div className="summary-grid">
        {fields.map((field) => (
          <div className="summary-field" key={field.label}>
            <div className="label">{field.label}</div>
            <div className="value">{field.value || '—'}</div>
          </div>
        ))}
      </div>

      <div className="summary-actions">
        <button
          className="btn btn-primary"
          onClick={onConfirm}
          disabled={isSubmitting}
        >
          {isSubmitting ? '⏳ Submitting...' : '✅ Confirm Registration'}
        </button>
        <button
          className="btn btn-secondary"
          onClick={onEdit}
          disabled={isSubmitting}
        >
          ✏️ Edit Information
        </button>
      </div>
    </div>
  )
}

export default RegistrationSummary
