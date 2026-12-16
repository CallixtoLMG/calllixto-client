export const getCustomerSelectionId = (value) =>
  typeof value === "string" ? value : value?.id ?? value?.value;

export const getCustomerSelectionName = (value) => value?.name || value?.text;

export const getCustomerSelectionLabel = (value, detail) => {
  const id = getCustomerSelectionId(value);
  return getCustomerSelectionName(value) || (detail?.id === id && detail?.name) || id || "";
};

export const toDefaultCustomerOption = ({ id, name, state }) => ({
  id, state, key: id, value: id, text: name,
});

export const hasBudgetCustomerFields = (value) => Boolean(
  getCustomerSelectionName(value) && value?.state
  && Array.isArray(value.addresses) && Array.isArray(value.phoneNumbers)
);

const getContacts = (value, detail, field) => {
  if (Array.isArray(value?.[field])) return value[field];
  if (Array.isArray(detail?.[field])) return detail[field];
  return detail ? [] : undefined;
};

export const resolveBudgetCustomer = (value, detail) => {
  const id = getCustomerSelectionId(value);
  if (!id) return null;
  const matchingDetail = detail?.id === id ? detail : undefined;
  return {
    id,
    name: getCustomerSelectionName(value) || matchingDetail?.name,
    state: matchingDetail?.state ?? value?.state,
    addresses: getContacts(value, matchingDetail, "addresses"),
    phoneNumbers: getContacts(value, matchingDetail, "phoneNumbers"),
  };
};
