"use client";
import { useUserContext } from "@/User";
import { useCreateProduct } from "@/api/products";
import { useGetSetting } from "@/api/settings";
import UnsavedChangesModal from "@/common/components/modals/ModalUnsavedChanges";
import { ENTITIES, PAGES } from "@/common/constants";
import { Loader, useBreadcrumContext, useNavActionsContext } from "@/components/layout";
import ProductForm from "@/components/products/ProductForm";
import { useUnsavedChanges } from "@/hooks";
import { RULES } from "@/roles";
import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { toast } from "react-hot-toast";

const CreateProduct = () => {
  const { userData } = useUserContext();
  const { push } = useRouter();
  const { data: blacklist, refetch: refetchBlacklist } = useGetSetting(ENTITIES.PRODUCT);
  const { setLabels } = useBreadcrumContext();
  const { resetActions } = useNavActionsContext();
  const createProduct = useCreateProduct();
  const formRef = useRef(null);
  const productUnsaved = useUnsavedChanges({
    formRef,
    onDiscard: () => formRef.current?.resetForm(),
  });
  const resolvedRole = userData?.roles?.[0] ?? userData?.role;
  const isUserResolved = userData?.isAuthorized === false || (userData?.isAuthorized && !!resolvedRole);
  const canCreateProduct = !!RULES.canCreateProduct[resolvedRole];

  useEffect(() => {
    resetActions();
    refetchBlacklist();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (isUserResolved && !canCreateProduct) {
      push(PAGES.NOT_FOUND.BASE);
    }
  }, [canCreateProduct, isUserResolved, push]);

  useEffect(() => {
    setLabels([{ name: 'Productos' }, { name: 'Crear' }]);
  }, [setLabels]);

  const { mutate, isPending } = useMutation({
    mutationFn: createProduct,
    onSuccess: async (response) => {
      if (response.statusOk) {
        push(PAGES.PRODUCTS.SHOW(response.product.id))
        toast.success('Producto creado!');
      } else {
        toast.error(`${response?.message} (${response?.error?.message})`);
      }
    },
    onError: (error) => {
      toast.error(error.message);
    }
  });

  if (!isUserResolved) {
    return <Loader active />;
  }

  if (!canCreateProduct) {
    return null;
  }

  return (
    <>
      <ProductForm
        ref={formRef}
        onSubmit={mutate}
        isLoading={isPending}
        blacklist={blacklist?.blacklist}
      />
      <UnsavedChangesModal
        open={productUnsaved.showModal}
        onDiscard={productUnsaved.handleDiscard}
        onContinue={productUnsaved.handleContinue}
      />
    </>
  )
};

export default CreateProduct;
