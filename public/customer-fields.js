// Customer choices shared by the browser and the server.
export const customerStatuses = [{ id: 'prospect', name: 'Prospect' }, { id: 'active', name: 'Active' }, { id: 'churned', name: 'Churned' }, { id: 'lost', name: 'Lost' }];
export const customerRequestFilters = [{ id: 'any', name: 'Any request' }, { id: 'important', name: 'Important request' }, { id: 'none', name: 'No requests' }];
export const customerFilterFields = ['customer', 'customerRequest', 'customerStatus', 'customerTier'];
export const customerSorts = ['customers', 'revenue'];
