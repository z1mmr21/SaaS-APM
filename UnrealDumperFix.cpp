// Исправленная функция GetPropertyTypeName с улучшенной обработкой типов
// и диагностикой проблем

// ===============================================
//   Дополнительные константы для свойств
// ===============================================
constexpr uintptr_t OFFSET_ARRAYPROPERTY_INNER = 0x70;        // FArrayProperty::Inner
constexpr uintptr_t OFFSET_OBJECTPROPERTY_CLASS = 0x70;       // FObjectPropertyBase::PropertyClass
constexpr uintptr_t OFFSET_ENUMPROPERTY_ENUM = 0x70;          // FEnumProperty::Enum
constexpr uintptr_t OFFSET_ENUMPROPERTY_UNDERLYING = 0x78;    // FEnumProperty::UnderlyingProp
constexpr uintptr_t OFFSET_BYTEPROPERTY_ENUM = 0x70;          // FByteProperty::Enum
constexpr uintptr_t OFFSET_MAPPROPERTY_KEY = 0x70;            // FMapProperty::KeyProp
constexpr uintptr_t OFFSET_MAPPROPERTY_VALUE = 0x78;          // FMapProperty::ValueProp
constexpr uintptr_t OFFSET_SETPROPERTY_ELEMENT = 0x70;        // FSetProperty::ElementProp
constexpr uintptr_t OFFSET_DELEGATEPROPERTY_SIGNATURE = 0x70; // FDelegateProperty::SignatureFunction

// ===============================================
//   Улучшенная функция определения типа свойства
// ===============================================
static std::string GetPropertyTypeName(uint64_t ffield_addr, const DumperConfig& cfg)
{
    if (!ffield_addr) {
        return "Unknown";
    }

    // Читаем ClassPrivate (указатель на FFieldClass)
    uint64_t class_private = ReadU64(ffield_addr + OFFSET_FFIELD_CLASS_PRIVATE);

    // ВАЖНО: Проверяем, нужна ли дешифрация для ClassPrivate
    // В некоторых версиях UE ClassPrivate может быть зашифрован
    // Если class_private выглядит как невалидный указатель (например, слишком маленький),
    // попробуйте использовать DecryptClass(ffield_addr) вместо прямого чтения

    if (!class_private) {
        printf("[!] ClassPrivate is NULL for FField at 0x%llX\n", ffield_addr);
        return "Unknown";
    }

    // Получаем имя класса свойства (BoolProperty, FloatProperty, etc.)
    std::string class_name = GetObjectShortName(class_private, cfg);

    // Добавляем диагностику
    printf("[DEBUG] FField: 0x%llX, ClassPrivate: 0x%llX, ClassName: %s\n",
           ffield_addr, class_private, class_name.c_str());

    // ===============================================
    // 1) ПРИМИТИВНЫЕ ТИПЫ
    // ===============================================
    if (class_name == "BoolProperty") {
        return "bool";
    }
    if (class_name == "Int8Property") {
        return "int8";
    }
    if (class_name == "Int16Property") {
        return "int16";
    }
    if (class_name == "IntProperty") {
        return "int32";
    }
    if (class_name == "Int64Property") {
        return "int64";
    }
    if (class_name == "ByteProperty") {
        // ByteProperty может быть либо uint8, либо enum
        uint64_t enum_addr = ReadU64(ffield_addr + OFFSET_BYTEPROPERTY_ENUM);
        if (enum_addr) {
            std::string enum_name = GetObjectShortName(enum_addr, cfg);
            return "uint8 " + enum_name;
        }
        return "uint8";
    }
    if (class_name == "UInt16Property") {
        return "uint16";
    }
    if (class_name == "UInt32Property") {
        return "uint32";
    }
    if (class_name == "UInt64Property") {
        return "uint64";
    }
    if (class_name == "FloatProperty") {
        return "float";
    }
    if (class_name == "DoubleProperty") {
        return "double";
    }
    if (class_name == "NameProperty") {
        return "FName";
    }
    if (class_name == "StrProperty") {
        return "FString";
    }
    if (class_name == "TextProperty") {
        return "FText";
    }

    // ===============================================
    // 2) STRUCT PROPERTY
    // ===============================================
    if (class_name == "StructProperty") {
        uint64_t struct_addr = ReadU64(ffield_addr + OFFSET_FSTRUCTPROPERTY_STRUCT);
        if (struct_addr) {
            std::string struct_name = GetObjectShortName(struct_addr, cfg);
            return "Struct " + struct_name;
        }
        return "Struct";
    }

    // ===============================================
    // 3) ENUM PROPERTY
    // ===============================================
    if (class_name == "EnumProperty") {
        // EnumProperty имеет два поля: Enum (UEnum*) и UnderlyingProp (FProperty*)
        uint64_t enum_addr = ReadU64(ffield_addr + OFFSET_ENUMPROPERTY_ENUM);
        uint64_t underlying_prop = ReadU64(ffield_addr + OFFSET_ENUMPROPERTY_UNDERLYING);

        std::string enum_name = "Invalid";
        if (enum_addr) {
            enum_name = GetObjectShortName(enum_addr, cfg);
        }

        // Определяем базовый тип (обычно uint8, но может быть int32, etc.)
        std::string base_type = "uint8";
        if (underlying_prop) {
            base_type = GetPropertyTypeName(underlying_prop, cfg);
        }

        return "Enum " + enum_name;
    }

    // ===============================================
    // 4) OBJECT/CLASS PROPERTIES
    // ===============================================
    if (class_name == "ObjectProperty" ||
        class_name == "ObjectPropertyBase")
    {
        uint64_t prop_class = ReadU64(ffield_addr + OFFSET_OBJECTPROPERTY_CLASS);
        if (prop_class) {
            std::string class_type = GetObjectShortName(prop_class, cfg);
            return class_type + "*";
        }
        return "UObject*";
    }

    if (class_name == "ObjectPtrProperty") {
        uint64_t prop_class = ReadU64(ffield_addr + OFFSET_OBJECTPROPERTY_CLASS);
        if (prop_class) {
            std::string class_type = GetObjectShortName(prop_class, cfg);
            return "ObjectPtr " + class_type;
        }
        return "OptionalProperty";
    }

    if (class_name == "WeakObjectProperty") {
        uint64_t prop_class = ReadU64(ffield_addr + OFFSET_OBJECTPROPERTY_CLASS);
        if (prop_class) {
            std::string class_type = GetObjectShortName(prop_class, cfg);
            return "TWeakObjectPtr<" + class_type + ">";
        }
        return "TWeakObjectPtr<UObject>";
    }

    if (class_name == "LazyObjectProperty") {
        uint64_t prop_class = ReadU64(ffield_addr + OFFSET_OBJECTPROPERTY_CLASS);
        if (prop_class) {
            std::string class_type = GetObjectShortName(prop_class, cfg);
            return "TLazyObjectPtr<" + class_type + ">";
        }
        return "TLazyObjectPtr<UObject>";
    }

    if (class_name == "SoftObjectProperty") {
        uint64_t prop_class = ReadU64(ffield_addr + OFFSET_OBJECTPROPERTY_CLASS);
        if (prop_class) {
            std::string class_type = GetObjectShortName(prop_class, cfg);
            return "TSoftObjectPtr<" + class_type + ">";
        }
        return "TSoftObjectPtr<UObject>";
    }

    if (class_name == "ClassProperty") {
        uint64_t meta_class = ReadU64(ffield_addr + 0x78); // MetaClass
        if (meta_class) {
            std::string class_type = GetObjectShortName(meta_class, cfg);
            return "Class " + class_type;
        }
        return "Class";
    }

    if (class_name == "SoftClassProperty") {
        uint64_t meta_class = ReadU64(ffield_addr + 0x78);
        if (meta_class) {
            std::string class_type = GetObjectShortName(meta_class, cfg);
            return "TSoftClassPtr<" + class_type + ">";
        }
        return "TSoftClassPtr<UObject>";
    }

    // ===============================================
    // 5) DELEGATE PROPERTIES
    // ===============================================
    if (class_name == "DelegateProperty") {
        uint64_t signature = ReadU64(ffield_addr + OFFSET_DELEGATEPROPERTY_SIGNATURE);
        if (signature) {
            std::string sig_name = GetObjectShortName(signature, cfg);
            return "Delegate " + sig_name;
        }
        return "Delegate";
    }

    if (class_name == "MulticastDelegateProperty" ||
        class_name == "MulticastInlineDelegateProperty" ||
        class_name == "MulticastSparseDelegateProperty")
    {
        uint64_t signature = ReadU64(ffield_addr + OFFSET_DELEGATEPROPERTY_SIGNATURE);
        if (signature) {
            std::string sig_name = GetObjectShortName(signature, cfg);
            return "MulticastSparseDelegate " + sig_name;
        }
        return "MulticastDelegate";
    }

    // ===============================================
    // 6) ARRAY PROPERTY
    // ===============================================
    if (class_name == "ArrayProperty") {
        // Проверяем несколько возможных offset для Inner
        uint64_t inner = ReadU64(ffield_addr + OFFSET_ARRAYPROPERTY_INNER);

        // Диагностика
        printf("[DEBUG] ArrayProperty at 0x%llX, Inner at +0x70: 0x%llX\n",
               ffield_addr, inner);

        // Проверяем, выглядит ли inner как валидный указатель
        // В x64 валидные указатели обычно в диапазоне 0x0000000000400000 - 0x00007FFFFFFFFFFF
        if (inner && inner > 0x10000 && inner < 0x800000000000) {
            std::string inner_type = GetPropertyTypeName(inner, cfg);
            return "TArray<" + inner_type + ">";
        } else {
            // Попробуем другие возможные offset
            printf("[!] Invalid Inner pointer 0x%llX, dumping ArrayProperty memory:\n", inner);
            DumpMemoryView(ffield_addr, controlRegister, 0x100);
            return "TArray<Unknown>";
        }
    }

    // ===============================================
    // 7) MAP PROPERTY
    // ===============================================
    if (class_name == "MapProperty") {
        uint64_t key_prop = ReadU64(ffield_addr + OFFSET_MAPPROPERTY_KEY);
        uint64_t value_prop = ReadU64(ffield_addr + OFFSET_MAPPROPERTY_VALUE);

        std::string key_type = key_prop ? GetPropertyTypeName(key_prop, cfg) : "Unknown";
        std::string value_type = value_prop ? GetPropertyTypeName(value_prop, cfg) : "Unknown";

        return "TMap<" + key_type + ", " + value_type + ">";
    }

    // ===============================================
    // 8) SET PROPERTY
    // ===============================================
    if (class_name == "SetProperty") {
        uint64_t element_prop = ReadU64(ffield_addr + OFFSET_SETPROPERTY_ELEMENT);
        if (element_prop) {
            std::string element_type = GetPropertyTypeName(element_prop, cfg);
            return "TSet<" + element_type + ">";
        }
        return "TSet<Unknown>";
    }

    // ===============================================
    // 9) INTERFACE PROPERTY
    // ===============================================
    if (class_name == "InterfaceProperty") {
        uint64_t interface_class = ReadU64(ffield_addr + 0x70);
        if (interface_class) {
            std::string interface_name = GetObjectShortName(interface_class, cfg);
            return "TScriptInterface<" + interface_name + ">";
        }
        return "TScriptInterface<IInterface>";
    }

    // ===============================================
    // 10) FALLBACK - возвращаем имя класса
    // ===============================================
    printf("[WARN] Unhandled property class: %s at 0x%llX\n", class_name.c_str(), ffield_addr);
    return class_name;
}


// ===============================================
//   ДОПОЛНИТЕЛЬНАЯ ДИАГНОСТИЧЕСКАЯ ФУНКЦИЯ
// ===============================================
// Используйте эту функцию для отладки конкретного свойства
static void DiagnoseProperty(uint64_t ffield_addr, const DumperConfig& cfg)
{
    printf("\n========================================\n");
    printf("[*] Diagnosing FField at 0x%llX\n", ffield_addr);
    printf("========================================\n");

    // Дампим первые 0x100 байт
    DumpMemoryView(ffield_addr, controlRegister, 0x100);

    // Читаем ключевые поля
    uint64_t class_private = ReadU64(ffield_addr + OFFSET_FFIELD_CLASS_PRIVATE);
    uint64_t next_field = ReadU64(ffield_addr + OFFSET_NEXT_FFIELD);
    uint32_t property_offset = ReadU32(ffield_addr + OFFSET_PROPERTY_OFFSET);
    uint32_t property_size = ReadU32(ffield_addr + OFFSET_PROPERTY_SIZE);

    printf("\n[*] Parsed fields:\n");
    printf("  ClassPrivate (+0x48): 0x%llX\n", class_private);
    printf("  Next (+0x58): 0x%llX\n", next_field);
    printf("  PropertyOffset (+0x84): 0x%X\n", property_offset);
    printf("  PropertySize (+0x74): 0x%X\n", property_size);

    if (class_private) {
        std::string class_name = GetObjectShortName(class_private, cfg);
        printf("  ClassName: %s\n", class_name.c_str());
    }

    std::string prop_name = FNameToString(ffield_addr, cfg, ffield_addr + OFFSET_PROPRETY_FNAME);
    printf("  PropertyName: %s\n", prop_name.c_str());

    printf("========================================\n\n");
}


// ===============================================
//   ПРИМЕР ИСПОЛЬЗОВАНИЯ ДЛЯ ОТЛАДКИ
// ===============================================
/*
// Добавьте в CollectClassProperties после чтения FField:

if (p.name == "bUseControllerRotationPitch") {
    printf("[DEBUG] Found problematic property!\n");
    DiagnoseProperty(f, cfg);
}
*/
