"use client";

import { useUserContext } from "@/User";
import { useCreateBudget, useGetBudget } from "@/api/budgets";
import { canSelectBudgetProduct, fetchProductsByIds } from "@/api/products";
import { useGetSetting } from "@/api/settings";
import { useConsumeStock } from "@/api/stock";
import { UnsavedChangesModal } from "@/common/components/modals";
import { ENTITIES, PAGES } from "@/common/constants";
import { mapToDropdownOptions } from "@/common/utils";
import BudgetForm from "@/components/budgets/BudgetForm";
import CreateBudgetDeliveriesForm from "@/components/budgets/CreateBudgetDeliveriesForm";
import { BUDGET_STATES, buildConsumeStockFlows, createClonedBudget, createEmptyBudget } from "@/components/budgets/budgets.constants";
import { Loader, useBreadcrumContext, useNavActionsContext } from "@/components/layout";
import CreateBudgetPayments from "@/components/payments/CreateBudgetPayment";
import { useBudgetTotals, useUnsavedChanges } from "@/hooks";
import { getSelectedAccountId } from "@/services/session";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FormProvider, useForm, useWatch } from "react-hook-form";
import { toast } from "react-hot-toast";
import { Tab } from "semantic-ui-react";

const CreateBudget = () => {
  const { userData } = useUserContext();
  const searchParams = useSearchParams();
  const { setLabels } = useBreadcrumContext();
  const { resetActions } = useNavActionsContext();
  const { push } = useRouter();
  const createBudget = useCreateBudget();
  const consumeStock = useConsumeStock();
  const cloneId = searchParams.get("clonar");
  const isCloning = Boolean(cloneId);
  const { data: paymentMethods, refetch: refetchPaymentMethods } = useGetSetting(ENTITIES.GENERAL);
  const {
    data: budgetSettings,
    isPlaceholderData: isBudgetSettingsPlaceholder,
    isLoading: isLoadingBudgetSettings,
    isRefetching: isRefetchingSettings,
  } = useGetSetting(ENTITIES.BUDGET);
  const { data: budget, isLoading: loadingBudget } = useGetBudget(cloneId);
  const accountId = getSelectedAccountId(userData);
  const cloneProductIds = useMemo(
    () => isCloning ? [...new Set((budget?.products ?? []).map(({ id }) => id))] : [],
    [budget?.products, isCloning],
  );
  const {
    data: currentCloneProducts,
    error: cloneProductsError,
    isFetching: loadingCloneProducts,
    isSuccess: cloneProductsLoaded,
  } = useQuery({
    queryKey: ["cloneBudgetProducts", accountId, cloneId, cloneProductIds],
    queryFn: ({ signal }) => fetchProductsByIds(cloneProductIds, { signal }),
    enabled: Boolean(accountId && cloneProductIds.length),
    refetchOnMount: true,
    retry: false,
  });

  const createBudgetMutation = useMutation({ mutationFn: createBudget, });
  const consumeStockMutation = useMutation({ mutationFn: consumeStock, });

  const isLoading = createBudgetMutation.isPending || consumeStockMutation.isPending;

  const isDraft = Boolean(budget && !cloneId);
  const [resolvedProductUpdatesCloneId, setResolvedProductUpdatesCloneId] = useState(null);
  const productUpdatesResolved = Boolean(cloneId) && resolvedProductUpdatesCloneId === cloneId;
  const handleProductUpdatesResolved = useCallback(() => {
    if (cloneId) {
      setResolvedProductUpdatesCloneId(cloneId);
    }
  }, [cloneId]);

  const cloneCatalogProducts = useMemo(
    () => cloneProductsLoaded ? currentCloneProducts.filter(canSelectBudgetProduct) : undefined,
    [cloneProductsLoaded, currentCloneProducts],
  );

  const paymentMethodOptions = useMemo(
    () => mapToDropdownOptions(paymentMethods?.paymentMethods || []),
    [paymentMethods]
  );

  const methods = useForm({
    defaultValues: undefined,
    mode: "onSubmit",
    reValidateMode: "onChange",
    shouldUnregister: false,
  });
  const formRef = useRef(null);
  const budgetUnsaved = useUnsavedChanges({
    formRef,
    onDiscard: () => methods.reset(defaultValues),
  });

  const clonedDefaults = useMemo(() => {
    if (!isCloning || !budget) return null;

    return createClonedBudget({
      budget,
      user: userData,
      paymentMethods: paymentMethodOptions,
    });
  }, [isCloning, budget, paymentMethodOptions, userData]);

  const draftDefaults = useMemo(() => {
    if (!isDraft || !budget) return null;

    return {
      ...budget,
      createdBy: userData?.name,
      paymentsMade: budget.paymentsMade || [],
    };
  }, [isDraft, budget, userData?.name]);

  const emptyDefaults = useMemo(() => {
    if (isCloning || isDraft || isBudgetSettingsPlaceholder) return null;
    if (!paymentMethodOptions?.length) return null;

    return {
      ...createEmptyBudget(userData),
      ...budgetSettings?.defaultsCreate,
      paymentMethods: paymentMethodOptions.map(m => m.value),
    };
  }, [paymentMethodOptions, budgetSettings?.defaultsCreate, isCloning, isDraft, isBudgetSettingsPlaceholder, userData]);

  const defaultValues = clonedDefaults || draftDefaults || emptyDefaults;

  const resetFormKey = cloneId || "create-budget";
  const lastResetKeyRef = useRef(null);

  useEffect(() => {
    formRef.current = {
      isDirty: () => methods.formState.isDirty,
      resetForm: () => methods.reset(defaultValues),
    };
  }, [defaultValues, methods]);

  useEffect(() => {
    if (!defaultValues) return;
    if (lastResetKeyRef.current === resetFormKey) return;

    methods.reset(defaultValues);
    lastResetKeyRef.current = resetFormKey;
  }, [defaultValues, methods, resetFormKey]);

  const watchProducts = useWatch({ control: methods.control, name: "products", });
  const watchGlobalDiscount = useWatch({ control: methods.control, name: "globalDiscount", });
  const watchAdditionalCharge = useWatch({ control: methods.control, name: "additionalCharge", });
  const watchState = useWatch({ control: methods.control, name: "state", });

  const isConfirmed = watchState === BUDGET_STATES.CONFIRMED.id;

  const { subtotal, subtotalAfterDiscount, total } = useBudgetTotals({
    products: watchProducts,
    globalDiscount: watchGlobalDiscount,
    additionalCharge: watchAdditionalCharge,
  });

  useEffect(() => {
    resetActions();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    setLabels([{ name: PAGES.BUDGETS.NAME }, { name: 'Crear' }]);
    refetchPaymentMethods();
  }, [setLabels, refetchPaymentMethods]);

  useEffect(() => {
    if (cloneProductsError) toast.error("No se pudieron verificar los productos. Se conservan los datos originales.");
  }, [cloneProductsError]);

  const handleCreateBudget = async (data) => {

    try {
      const response = await createBudgetMutation.mutateAsync(data);

      if (!response?.statusOk) {
        toast.error(response?.error?.message || "Error al crear presupuesto");
        return;
      }

      const budgetId = response?.budget?.id;

      if (!budgetId) {
        toast.error("No se pudo obtener el ID del presupuesto");
        return;
      }

      let consumeError = false;

      if (data.state === BUDGET_STATES.CONFIRMED.id) {
        const products = methods.getValues("products");
        const deliveryNote = methods.getValues("deliveryNote");

        const flows = buildConsumeStockFlows(products);

        if (flows.length) {
          const consumeResponse = await consumeStockMutation.mutateAsync({
            budgetId,
            deliveryNote,
            inflow: false,
            flows,
          });

          if (!consumeResponse?.statusOk || consumeResponse?.error) {
            consumeError = true;
          }
        }
      }

      if (consumeError) {
        toast(
          "Presupuesto creado, pero hubo un error al registrar la entrega.",
          { icon: "⚠️" }
        );
      } else {
        toast.success("Presupuesto creado");
      }

      if (
        data.state === BUDGET_STATES.CONFIRMED.id ||
        data.state === BUDGET_STATES.PENDING.id
      ) {
        methods.reset(data);
        budgetUnsaved.runWithoutPrompt(() => push(PAGES.BUDGETS.SHOW(budgetId)));
      } else {
        methods.reset(data);
        budgetUnsaved.runWithoutPrompt(() => push(`${PAGES.BUDGETS.SHOW(budgetId)}/borrador`));
      }

    } catch (error) {
      toast.error(error?.message || "Error inesperado");
    }
  };

  const panes = [
    {
      menuItem: "Venta",
      render: () => (
        <Tab.Pane>
          <BudgetForm
            key={resetFormKey}
            budget={budget}
            cloneCatalogProducts={cloneCatalogProducts}
            user={userData}
            isLoading={isLoading}
            settings={budgetSettings}
            subtotal={subtotal}
            subtotalAfterDiscount={subtotalAfterDiscount}
            total={total}
            isCloning={isCloning}
            isDraft={isDraft}
            paymentMethods={paymentMethodOptions}
            onSubmit={handleCreateBudget}
            productUpdatesResolved={productUpdatesResolved}
            onProductUpdatesResolved={handleProductUpdatesResolved}
          />
        </Tab.Pane>
      ),
    },
    ...(isConfirmed
      ? [
        {
          menuItem: "Pagos",
          render: () => (
            <Tab.Pane>
              <CreateBudgetPayments total={total} update noBorder noBoxShadow padding="0px" />
            </Tab.Pane>
          ),
        },
        {
          menuItem: "Entregas",
          render: () => (
            <Tab.Pane>
              <CreateBudgetDeliveriesForm create />
            </Tab.Pane>
          ),
        },
      ]
      : []),
  ];

  return (
    <Loader active={loadingBudget || loadingCloneProducts || isLoadingBudgetSettings || isRefetchingSettings}>
      <FormProvider {...methods}>
        <Tab
          panes={panes}
          defaultActiveIndex={0}
        />
        <UnsavedChangesModal
          open={budgetUnsaved.showModal}
          onDiscard={budgetUnsaved.handleDiscard}
          onContinue={budgetUnsaved.handleContinue}
        />
      </FormProvider>
    </Loader>
  )
};

export default CreateBudget;
