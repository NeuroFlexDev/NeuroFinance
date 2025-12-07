import { useState, useEffect, useRef, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import './customSelect.css';

export const CustomSelect = ({
  value,
  onChange,
  options = [],
  placeholder = "Выбрать...",
  disabled = false,
  variant = 'default',
  searchable = false,
  className = '',
  style = {}
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");

  const selectRef = useRef(null);
  const dropdownRef = useRef(null);

  const isCategoryVariant = variant === 'category';
  const triggerHeight = isCategoryVariant ? 36 : 42;
  const triggerFontSize = isCategoryVariant ? '13px' : '14px';
  const arrowSize = isCategoryVariant ? 14 : 16;

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (
        selectRef.current &&
        !selectRef.current.contains(event.target) &&
        dropdownRef.current &&
        !dropdownRef.current.contains(event.target)
      ) {
        setIsOpen(false);
        setSearchTerm("");
      }
    };

    if (isOpen) {
      document.addEventListener("mousedown", handleClickOutside);
      document.addEventListener("touchstart", handleClickOutside);
    }

    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("touchstart", handleClickOutside);
    };
  }, [isOpen]);

  useEffect(() => {
    const handleEscape = (event) => {
      if (event.key === 'Escape' && isOpen) {
        setIsOpen(false);
        setSearchTerm("");
      }
    };
    document.addEventListener('keydown', handleEscape);
    return () => document.removeEventListener('keydown', handleEscape);
  }, [isOpen]);

  useLayoutEffect(() => {
    if (!isOpen || !dropdownRef.current || !selectRef.current) return;

    const selectRect = selectRef.current.getBoundingClientRect();
    const dropdownRect = dropdownRef.current.getBoundingClientRect();
    const windowHeight = window.innerHeight;
    const windowWidth = window.innerWidth;
    const isMobile = windowWidth <= 600;
    const el = dropdownRef.current;

    if (isMobile) {
      const maxHeight = Math.min(320, windowHeight - 80);
      const desiredTop = selectRect.bottom + 8;
      const top =
        desiredTop + maxHeight > windowHeight
          ? Math.max(16, windowHeight - maxHeight - 16)
          : desiredTop;

      el.style.position = "fixed";
      el.style.left = "16px";
      el.style.right = "16px";
      el.style.width = `calc(100vw - 32px)`;
      el.style.top = `${top}px`;
      el.style.maxHeight = `${maxHeight}px`;
      el.style.zIndex = "99999";
      return;
    }

    let top = selectRect.bottom + window.scrollY + 4;
    let left = selectRect.left + window.scrollX;
    const width = selectRect.width;

    if (selectRect.bottom + dropdownRect.height > windowHeight - 10) {
      top = selectRect.top + window.scrollY - dropdownRect.height - 4;
    }

    el.style.position = "absolute";
    el.style.top = `${top}px`;
    el.style.left = `${left}px`;
    el.style.width = `${width}px`;
    el.style.zIndex = "99999";
  }, [isOpen, searchTerm, options.length]);

  const filteredOptions = options.filter(option =>
    option.label.toLowerCase().includes(searchTerm.toLowerCase()) ||
    option.value.toString().toLowerCase().includes(searchTerm.toLowerCase())
  );

  const selectedOption = options.find(opt => opt.value === value) || {
    value: "",
    label: placeholder
  };

  const handleSelect = (option) => {
    onChange(option.value);
    setIsOpen(false);
    setSearchTerm("");
  };

  const handleTriggerClick = () => {
    if (!disabled) {
      setIsOpen(!isOpen);
    }
  };

  useEffect(() => {
    if (isOpen && searchable && dropdownRef.current) {
       setTimeout(() => {
         const searchInput = dropdownRef.current?.querySelector('.custom-select__search');
         if (searchInput) searchInput.focus();
       }, 50);
    }
  }, [isOpen, searchable]);

  const dropdownContent = (
    <div
      ref={dropdownRef}
      className="custom-select__dropdown"
      onClick={(e) => e.stopPropagation()}
    >
      {searchable && options.length > 5 && (
        <div className="custom-select__search-container">
          <input
            type="text"
            className="custom-select__search"
            placeholder="Поиск..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>
      )}

      <div className="custom-select__options">
        {filteredOptions.length > 0 ? (
          filteredOptions.map((option, index) => (
            <div
              key={option.value || `option-${index}`}
              className={`custom-select__option ${value === option.value ? 'selected' : ''}`}
              onClick={() => handleSelect(option)}
              style={{
                padding: isCategoryVariant ? '8px 14px' : '10px 16px',
                fontSize: isCategoryVariant ? '13px' : '14px'
              }}
            >
              <span className="custom-select__option-label">{option.label}</span>
              {value === option.value && (
                <svg
                  className="custom-select__check"
                  width={isCategoryVariant ? 14 : 16}
                  height={isCategoryVariant ? 14 : 16}
                  viewBox="0 0 24 24"
                  fill="none"
                >
                  <path
                    d="M20 6L9 17l-5-5"
                    stroke="#04120c"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              )}
            </div>
          ))
        ) : (
          <div className="custom-select__no-results">
            Ничего не найдено
          </div>
        )}
      </div>
    </div>
  );

  return (
    <>
      <div
        ref={selectRef}
        className={`custom-select ${isCategoryVariant ? 'custom-select--category' : ''} ${disabled ? 'disabled' : ''} ${isOpen ? 'is-open' : ''} ${className}`}
        style={style}
      >
        <div
          className="custom-select__trigger"
          onClick={handleTriggerClick}
          style={{
            height: `${triggerHeight}px`,
            fontSize: triggerFontSize,
            opacity: disabled ? 0.6 : 1,
            cursor: disabled ? 'not-allowed' : 'pointer'
          }}
        >
          <span className="custom-select__value">
            {selectedOption.label}
          </span>
          <div className={`custom-select__arrow ${isOpen ? 'open' : ''}`}>
            <svg width={arrowSize} height={arrowSize} viewBox="0 0 24 24" fill="none">
              <path
                d="m6 9 6 6 6-6"
                stroke="var(--muted, #888)"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
        </div>
      </div>

      {isOpen && createPortal(dropdownContent, document.body)}
    </>
  );
};

export const CategorySelect = (props) => {
  return <CustomSelect variant="category" {...props} />;
};

export default CustomSelect;
