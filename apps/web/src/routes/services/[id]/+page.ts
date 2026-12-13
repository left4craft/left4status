import { services } from '../../../../../../config/services';
export const entries = () => services.map(({ id }) => ({ id }));
export const load = ({ params }: { params: { id: string } }) => ({ id: params.id });
