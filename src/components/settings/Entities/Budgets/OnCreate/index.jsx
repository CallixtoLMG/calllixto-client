import { activeCustomerSearch, useGetCustomer } from "@/api/customers";
import { Box, FlexColumn } from "@/common/components/custom";
import { GroupedButtonsControlled, NumberControlled, RemoteSearchControlled } from "@/common/components/form";
import { COLORS, CONTENT_SIZES, ICONS } from "@/common/constants";
import { BUDGET_STATES, PICK_UP_IN_STORE } from "@/components/budgets/budgets.constants";
import {
  getCustomerSelectionId,
  getCustomerSelectionLabel,
  getCustomerSelectionName,
  toDefaultCustomerOption,
} from "@/components/customers/customerSelection";
import SettingsAccordionTitle from "@/components/settings/Common/SettingsAccordionTitle";
import SettingsFieldLabel from "@/components/settings/Common/SettingsFieldLabel";
import { AnimatedContent, AnimatedInner } from "@/components/settings/Common/styles";
import { SETTINGS_HELP_TEXTS } from "@/components/settings/settings.constants";
import { useState } from "react";
import { useFormContext } from "react-hook-form";
import { Accordion } from "semantic-ui-react";

const OnCreate = () => {

  const [isAccordionOpen, setIsAccordionOpen] = useState(false);
  const [isAccordionExpanded, setIsAccordionExpanded] = useState(false);
  const toggleAccordion = () => {
    setIsAccordionExpanded(false);
    setIsAccordionOpen((open) => !open);
  };
  // Visible overflow gives the grid row a minimum height during opening.
  const handleAccordionTransitionEnd = ({ target, currentTarget, propertyName }) => {
    if (isAccordionOpen && target === currentTarget && propertyName === "grid-template-rows") {
      setIsAccordionExpanded(true);
    }
  };
  const { watch } = useFormContext();
  const [defaultsCreate, defaultsCreateCustomer] = watch(['defaultsCreate', "defaultsCreate.customer"]);
  const detailId = getCustomerSelectionName(defaultsCreateCustomer) ? undefined : getCustomerSelectionId(defaultsCreateCustomer);
  const { data: customerDetail } = useGetCustomer(detailId);

  return (
    <Box $marginBottom="5px">
      <Accordion fluid>
        <SettingsAccordionTitle
          active={isAccordionOpen}
          helpText={SETTINGS_HELP_TEXTS.BUDGET_ON_CREATE}
          onClick={toggleAccordion}
        >
          Al crear una venta
        </SettingsAccordionTitle>
        <Accordion.Content active>
          <AnimatedContent $active={isAccordionOpen} onTransitionEnd={handleAccordionTransitionEnd}>
            <AnimatedInner $active={isAccordionExpanded}>
              <FlexColumn $rowGap="15px">
                <GroupedButtonsControlled
                  label={
                    <SettingsFieldLabel helpText={SETTINGS_HELP_TEXTS.BUDGET_DEFAULT_STATE}>
                      Estado por defecto
                    </SettingsFieldLabel>
                  }
                  name="defaultsCreate.state"
                  width={CONTENT_SIZES.FIT}
                  color={defaultsCreate?.state === BUDGET_STATES.CONFIRMED.id ? COLORS.GREEN : COLORS.ORANGE}
                  buttons={[
                    { text: 'Confirmado', icon: ICONS.CHECK, value: BUDGET_STATES.CONFIRMED.id },
                    { text: 'Pendiente', icon: ICONS.HOURGLASS_HALF, value: BUDGET_STATES.PENDING.id },
                  ]}
                />
                <GroupedButtonsControlled
                  label={
                    <SettingsFieldLabel helpText={SETTINGS_HELP_TEXTS.BUDGET_DEFAULT_DELIVERY}>
                      Entrega por defecto
                    </SettingsFieldLabel>
                  }
                  width={CONTENT_SIZES.FIT}
                  color={COLORS.BLUE}
                  name="defaultsCreate.pickUpInStore"
                  buttons={[
                    { text: PICK_UP_IN_STORE, icon: ICONS.WAREHOUSE, value: true },
                    { text: 'Enviar a dirección', icon: ICONS.TRUCK, value: false },
                  ]}
                />
                <RemoteSearchControlled
                  name="defaultsCreate.customer"
                  width="300px"
                  label={
                    <SettingsFieldLabel helpText={SETTINGS_HELP_TEXTS.BUDGET_DEFAULT_CUSTOMER}>
                      Cliente por defecto
                    </SettingsFieldLabel>
                  }
                  search={activeCustomerSearch}
                  clearable
                  placeholder="A0001"
                  getResultProps={(customer) => ({
                    key: customer.id,
                    title: customer.name,
                    description: customer.id,
                    value: toDefaultCustomerOption(customer),
                  })}
                  getDisplayValue={(value) => getCustomerSelectionLabel(value, customerDetail)}
                />
                <NumberControlled
                  name="defaultsCreate.expirationOffsetDays"
                  label={
                    <SettingsFieldLabel helpText={SETTINGS_HELP_TEXTS.BUDGET_DEFAULT_EXPIRATION_DAYS}>
                      Días para el vencimiento por defecto
                    </SettingsFieldLabel>
                  }
                  width={CONTENT_SIZES.FIT}
                  placeholder="15"
                />
              </FlexColumn>
            </AnimatedInner>
          </AnimatedContent>
        </Accordion.Content>
      </Accordion>
    </Box>
  );
};

export default OnCreate;
