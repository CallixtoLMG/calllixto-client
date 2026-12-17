import useRemoteSearch from "@/hooks/useRemoteSearch";
import { SearchControlled } from "./SearchControlled";

export const RemoteSearchControlled = ({ search, minCharacters, ...props }) => {
  const remoteSearch = useRemoteSearch(search, minCharacters);
  return <SearchControlled {...props} remoteSearch={remoteSearch} />;
};
