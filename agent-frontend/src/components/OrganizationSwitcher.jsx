import { Building2, ChevronDown } from 'lucide-react';

export default function OrganizationSwitcher({
    organizations = [],
    activeOrganizationId,
    onChange,
    disabled = false
}) {
    const activeOrganization = organizations.find(
        organization =>
            organization.organization_id === activeOrganizationId
    );

    if (!organizations.length) {
        return (
            <div className="organization-switcher-empty">
                No active organization
            </div>
        );
    }

    return (
        <div className="organization-switcher">
            <Building2 size={16} />

            <select
                aria-label="Select organization"
                value={activeOrganizationId || ''}
                disabled={disabled}
                onChange={event => onChange(event.target.value)}
            >
                {organizations.map(organization => (
                    <option
                        key={organization.organization_id}
                        value={organization.organization_id}
                    >
                        {organization.organization_name}
                    </option>
                ))}
            </select>

            <ChevronDown size={14} />

            {activeOrganization && (
                <span className="organization-role">
                    {activeOrganization.role.replaceAll('_', ' ')}
                </span>
            )}
        </div>
    );
}