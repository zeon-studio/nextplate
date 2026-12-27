import { useState } from "react";

// how to use
// const { loadedItems, loadItemsHandler, loadItemsFinished } = useLoadMore(filteredWebsites, 6);
// returns {loadedItems, loadItemsHandler, loadItemsFinished}

const useLoadMore = (items: Array<any>, loadPerClick: number) => {
  const [visibleCount, setVisibleCount] = useState<number>(loadPerClick);

  const loadItemsHandler = () => {
    setVisibleCount(visibleCount + loadPerClick);
  };

  return {
    loadedItems: items.slice(0, visibleCount),
    loadItemsHandler,
    loadItemsFinished: visibleCount >= items.length,
  };
};

export default useLoadMore;
